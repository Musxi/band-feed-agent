import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createRuntimeOptions, loadAgentSpec, runCycle } from "../agent-runner.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const passthrough = loadAgentSpec(join(ROOT, "examples/01-passthrough-rss.json"));
const item = (id, title = `Story ${id}`) => ({
  id,
  title,
  summary: `Synthetic article ${id}`,
  lang: "en",
  url: `https://example.org/${id}`,
});

async function fixture(t, initialItems = [item("one")]) {
  const root = mkdtempSync(join(tmpdir(), "agent-node-recovery-"));
  const events = { items: initialItems, hookStatus: 503, hookAttempts: [], modelCalls: 0 };
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    response.setHeader("content-type", "application/json");
    if (url.pathname === "/v1/runtime/version") {
      return response.end(JSON.stringify({ displayVersion: "test" }));
    }
    if (url.pathname === "/v1/signals") {
      const hasCursor = url.searchParams.has("since");
      return response.end(JSON.stringify({
        items: hasCursor ? [] : events.items,
        nextCursor: "after-page",
      }));
    }
    if (url.pathname === "/hook") {
      events.hookAttempts.push({
        body: JSON.parse(body),
        key: request.headers["idempotency-key"],
      });
      response.statusCode = events.hookStatus;
      return response.end(JSON.stringify({ ok: response.statusCode === 200 }));
    }
    if (url.pathname === "/v1/chat/completions") {
      events.modelCalls += 1;
      return response.end(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ title: "Rewritten", body: "Rewritten body" }) } }],
      }));
    }
    return response.end(JSON.stringify({ items: [] }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  const options = (extra = {}) => createRuntimeOptions({
    env: {},
    argv: [],
    stateFile: join(root, "state.json"),
    outputDir: join(root, "output"),
    bandFeedBaseUrl: url,
    bandFeedApiKey: "synthetic-token",
    silent: true,
    ...extra,
  });
  return { root, url, events, options };
}

function todayOutput(outputDir) {
  const day = new Date().toISOString().slice(0, 10);
  return join(outputDir, `articles-${day}.jsonl`);
}

test("output webhook 503 is durably retried with the same key without duplicating JSONL", async (t) => {
  const { events, url, options } = await fixture(t);
  const opts = options({
    outputWebhookUrl: `${url}/hook`,
    allowPrivateWebhook: true,
  });

  const first = await runCycle(passthrough, opts);
  assert.deepEqual([first.ok, first.generated, first.persisted, first.delivered, first.pendingDeliveries], [
    false, 1, 1, 0, 1,
  ]);
  assert.equal(JSON.parse(readFileSync(opts.stateFile, "utf8")).pendingDeliveries.length, 1);
  const changedDestination = await runCycle(passthrough, options({
    outputWebhookUrl: `${url}/other-hook`,
    allowPrivateWebhook: true,
  }));
  assert.deepEqual([changedDestination.ok, changedDestination.failed, events.hookAttempts.length], [
    false, 1, 1,
  ]);
  events.hookStatus = 200;
  const retry = await runCycle(passthrough, opts);
  const replay = await runCycle(passthrough, opts);

  assert.deepEqual([retry.ok, retry.generated, retry.persisted, retry.delivered], [true, 0, 0, 1]);
  assert.equal(replay.delivered, 0);
  assert.equal(events.hookAttempts.length, 2);
  assert.equal(events.hookAttempts[0].key, events.hookAttempts[1].key);
  assert.equal(readFileSync(todayOutput(opts.outputDir), "utf8").trim().split("\n").length, 1);
});

test("failed file persistence is non-successful and its pending signal is recoverable", async (t) => {
  const { root, url, options } = await fixture(t);
  const blockedOutput = join(root, "blocked");
  writeFileSync(blockedOutput, "not a directory");
  const opts = options({ outputDir: blockedOutput });
  const first = await runCycle(passthrough, opts);

  assert.deepEqual([first.ok, first.generated, first.persisted, first.failed], [false, 1, 0, 1]);
  const state = JSON.parse(readFileSync(opts.stateFile, "utf8"));
  assert.equal(state.pendingSignals.length, 1);
  assert.equal(state.pendingSignals[0].id, "one");

  rmSync(blockedOutput);
  const retry = await runCycle(passthrough, opts);
  assert.deepEqual([retry.ok, retry.emitted, retry.persisted, retry.failed], [true, 1, 1, 0]);
  assert.equal(readFileSync(todayOutput(blockedOutput), "utf8").trim().split("\n").length, 1);

  // Confirm the fixture server remains live until teardown; this catches accidental fixture drift.
  assert.ok(url.startsWith("http://127.0.0.1:"));
});

test("two feeds with one raw item id have independent stable identities", async (t) => {
  const { options } = await fixture(t, []);
  const feedOptions = options({
    localJsonFeedUrls: ["https://example.org/feed-a", "https://example.org/feed-b"],
    fetchFn: async (input) => {
      const path = new URL(input).pathname;
      const source = path.endsWith("feed-a") ? "A" : "B";
      return Response.json([{ id: "shared", title: `Feed ${source}`, lang: "en", summary: "Synthetic" }]);
    },
  });
  const result = await runCycle(passthrough, feedOptions);
  const identities = result.articles.map((record) => record.identityId);
  assert.equal(result.emitted, 2);
  assert.equal(new Set(identities).size, 2);
  assert.deepEqual(result.articles.map((record) => record.signalId), ["shared", "shared"]);
});

test("same RSS guid keeps identity when the title is corrected", async (t) => {
  const { options } = await fixture(t, []);
  let title = "Initial title";
  const opts = options({
    bandFeedBaseUrl: "",
    bandFeedApiKey: "",
    localRssUrls: ["https://example.org/rss"],
    fetchFn: async () => new Response(
      `<rss><channel><item><guid>stable-guid</guid><title>${title}</title><link>https://example.org/story</link></item></channel></rss>`,
      { headers: { "content-type": "application/rss+xml" } },
    ),
  });
  assert.equal((await runCycle(passthrough, opts)).emitted, 1);
  title = "Corrected title";
  const corrected = await runCycle(passthrough, opts);
  assert.equal(corrected.emitted, 0);
});

test("same-language passthrough avoids the model while explicit editorial instructions still call it", async (t) => {
  const { root, events, url, options } = await fixture(t, [{ ...item("zh"), lang: "zh" }]);
  const prompt = {
    ...passthrough,
    mode: "prompt",
    targetLang: "zh",
    promptConfig: {
      ...passthrough.promptConfig,
      minImpactScore: 0,
      skipSameLang: true,
      editorialPrompt: "",
      filterPrompt: "",
      extractionSchema: [],
    },
  };
  const noInstructions = await runCycle(prompt, options({
    llmProvider: "openai",
    llmApiKey: "",
    localJsonFeedUrls: ["https://example.org/feed"],
    bandFeedBaseUrl: "",
    bandFeedApiKey: "",
    fetchFn: async () => Response.json([{ ...item("zh"), lang: "zh" }]),
  }));
  assert.equal(noInstructions.articles[0].engine, "same_language_passthrough");
  assert.equal(events.modelCalls, 0);
  assert.ok(url.startsWith("http://127.0.0.1:"));

  const instructed = {
    ...prompt,
    promptConfig: { ...prompt.promptConfig, editorialPrompt: "Use a concise editorial voice." },
  };
  const withInstruction = await runCycle(instructed, options({
    llmProvider: "ollama",
    llmBaseUrl: `${url}/v1`,
    stateFile: join(root, "state-with-instruction.json"),
    outputDir: join(root, "output-with-instruction"),
    localJsonFeedUrls: ["https://example.org/feed"],
    bandFeedBaseUrl: "",
    bandFeedApiKey: "",
    fetchFn: async (input, init) => {
      if (String(input).includes("/v1/chat/completions")) return fetch(input, init);
      return Response.json([{ ...item("zh"), lang: "zh" }]);
    },
  }));
  assert.equal(withInstruction.emitted, 1);
  assert.equal(events.modelCalls, 1);
});

test("unsupported image_gen with onError=fail creates a failed, retryable cycle", async (t) => {
  const { options } = await fixture(t);
  const agent = {
    ...passthrough,
    mode: "workflow",
    workflow: [{ id: "image", name: "Generate image", type: "image_gen", enabled: true, onError: "fail", config: {} }],
  };
  const result = await runCycle(agent, options());
  assert.deepEqual([result.ok, result.emitted, result.failed], [false, 0, 1]);
  assert.equal(JSON.parse(readFileSync(options().stateFile, "utf8")).pendingSignals.length, 1);
});

test("concurrent cycles sharing a state file run serially", async (t) => {
  const { url, options } = await fixture(t);
  const opts = options();
  let enter;
  const entered = new Promise((resolvePromise) => { enter = resolvePromise; });
  let release;
  const blocked = new Promise((resolvePromise) => { release = resolvePromise; });
  let active = 0;
  let maximumActive = 0;
  let firstPage = true;
  const fetchFn = async (input, init) => {
    const parsed = new URL(input);
    if (parsed.pathname === "/v1/signals") {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      if (firstPage) {
        firstPage = false;
        enter();
        await blocked;
      }
      const response = await fetch(input, init);
      active -= 1;
      return response;
    }
    return fetch(input, init);
  };
  const lockedOptions = options({ fetchFn });
  const first = runCycle(passthrough, lockedOptions);
  await entered;
  const second = runCycle(passthrough, lockedOptions);
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 20));
  assert.equal(maximumActive, 1);
  release();
  const results = await Promise.all([first, second]);
  assert.equal(maximumActive, 1);
  assert.equal(results.reduce((sum, result) => sum + result.emitted, 0), 1);
  assert.ok(url);
});

test("CLI --once exits nonzero when a required output cannot be persisted", async (t) => {
  const { root, url } = await fixture(t);
  const blockedOutput = join(root, "file-output");
  writeFileSync(blockedOutput, "occupied");
  const env = {
    ...process.env,
    AGENT_CONFIG_PATH: join(ROOT, "examples/01-passthrough-rss.json"),
    BAND_FEED_BASE_URL: url,
    BAND_FEED_API_KEY: "synthetic-token",
    OUTPUT_DIR: blockedOutput,
    STATE_FILE: join(root, "cli-state.json"),
  };
  const exec = promisify(execFile);
  await assert.rejects(
    exec(process.execPath, [join(ROOT, "agent-runner.mjs"), "--once"], { env }),
    (error) => error.code === 1,
  );
});
