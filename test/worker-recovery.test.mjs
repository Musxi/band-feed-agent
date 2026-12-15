import assert from "node:assert/strict";
import test from "node:test";
import worker, { runAgentCycle } from "../worker.mjs";

const output = "https://example.org/receive";
const signals = ["a", "b"].map((id) => ({
  id, title: `Story ${id}`, summary: `News ${id}`, lang: "en", impactScore: 80,
}));

function fixture(agent = {}, items = signals) {
  const store = new Map();
  const pages = [];
  const models = [];
  const hooks = [];
  const env = {
    AGENT_CONFIG_JSON: JSON.stringify({ id: "editor", ...agent }),
    BAND_FEED_APP_ID: "news",
    AGENT_STATE: {
      async get(key) { return store.get(key) ?? null; },
      async put(key, value) { store.set(key, value); },
    },
    BAND_FEED: {
      async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/v1/chat/completions") {
          const { messages } = await req.json();
          const { signal } = JSON.parse(messages.at(-1).content);
          models.push(signal.id);
          const content = JSON.stringify({ title: signal.title, body: `Edited ${signal.id}` });
          return Response.json({ choices: [{ message: { content } }] });
        }
        const cursor = url.searchParams.get("since");
        pages.push(cursor);
        return Response.json({ items: cursor === "after" ? [] : items, nextCursor: "after" });
      },
    },
  };
  const hook = (status) => async (url, init) => {
    const key = new Headers(init.headers).get("Idempotency-Key");
    const { signalId } = JSON.parse(init.body);
    hooks.push({ url, key, signalId, body: init.body });
    return new Response(null, { status: signalId === "b" ? status : 200 });
  };
  return { env, store, hook, hooks, models, pages };
}

for (const status of [302, 429, 503]) {
  test(`output ${status}: only the unfinished record replays after restart`, async () => {
    const { env, store, hook, hooks, models, pages } = fixture({ mode: "prompt" }, [...signals, ...signals]);
    env.OUTPUT_WEBHOOK_URL = output;
    store.set("cursor:news", "before");
    const first = await runAgentCycle(env, { fetchFn: hook(status) });
    assert.equal(first.ok, false);
    assert.deepEqual([first.generated, first.persisted, first.delivered, first.failed], [2, 2, 1, 1]);
    assert.deepEqual(first.articles.map((record) => record.signalId), ["a"]);
    assert.equal(first.nextCursor, "before");
    const snapshot = JSON.parse(store.get("state:news"));
    assert.deepEqual(snapshot.seenIds, ["a"]);
    assert.equal(snapshot.cursor, "before");
    assert.equal(snapshot.lastRun.receipts[1].delivered, false);
    assert.equal(store.get("state:news").includes(output), false);
    const cold = await import(`../worker.mjs?cold=${status}`);
    await assert.rejects(cold.runAgentCycle({ ...env, OUTPUT_WEBHOOK_URL: `${output}/other` }), /OUTPUT_WEBHOOK_URL/);
    const second = await cold.runAgentCycle(env, { fetchFn: hook(200) });
    assert.deepEqual([second.generated, second.persisted, second.delivered, second.failed], [0, 0, 1, 0]);
    assert.equal(second.nextCursor, "after");
    assert.equal((await cold.runAgentCycle(env, { fetchFn: hook(200) })).emitted, 0);
    assert.deepEqual(pages, ["before", "after"]);
    assert.deepEqual(models, ["a", "b"]);
    assert.deepEqual(hooks.map((h) => h.signalId), ["a", "b", "b"]);
    assert.ok(hooks[1].key);
    assert.notEqual(hooks[0].key, hooks[1].key);
    assert.deepEqual(hooks[1], hooks[2]);
    assert.deepEqual(second.articles[0], JSON.parse(hooks[2].body));
  });
}

test("a failed checkpoint cannot move the cursor or cause a second acknowledged delivery", async () => {
  const { env, store, hooks, hook, models } = fixture({ mode: "prompt" }, signals.slice(0, 1));
  env.OUTPUT_WEBHOOK_URL = output;
  const save = env.AGENT_STATE.put;
  env.AGENT_STATE.put = async (key, value) => {
    if (key === "state:news") throw new Error("checkpoint unavailable");
    return save(key, value);
  };
  await assert.rejects(runAgentCycle(env, { fetchFn: hook(200) }), /checkpoint unavailable/);
  assert.equal(store.has("cursor:news"), false);
  env.AGENT_STATE.put = save;
  const cold = await import("../worker.mjs?cold=checkpoint");
  const retried = await cold.runAgentCycle(env, { fetchFn: hook(200) });
  assert.equal(retried.nextCursor, "after");
  assert.equal(hooks.length, 1);
  assert.deepEqual(models, ["a"]);
});

const push = { id: "push", type: "webhook_push", config: { endpoint: output }, onError: "fail" };

test("workflow fail holds the page, replays only failed IDs and skips earlier acknowledged steps", async () => {
  const workflow = [{ ...push, id: "first", config: { endpoint: `${output}/first` } }, push];
  const { env, store, hooks, hook } = fixture({ mode: "workflow", workflow });
  const first = await runAgentCycle(env, {
    fetchFn: (url, init) => hook(url === output ? 503 : 200)(url, init),
  });
  assert.equal(first.ok, false);
  assert.match(first.warnings.join(), /503/);
  assert.equal(first.emitted, 1);
  assert.deepEqual(JSON.parse(store.get("seen:news")), ["a"]);
  assert.equal(store.has("cursor:news"), false);
  const second = await runAgentCycle(env, { fetchFn: hook(200) });
  assert.equal(second.nextCursor, "after");
  assert.deepEqual(second.articles.map((r) => r.signalId), ["b"]);
  assert.deepEqual(hooks.map((h) => h.signalId), ["a", "a", "b", "b", "b"]);
  assert.notEqual(hooks[2].key, hooks[3].key);
  assert.deepEqual(hooks[3], hooks[4]);
});

for (const onError of ["skip", "fallback"]) {
  test(`workflow ${onError} handles failed webhook explicitly`, async () => {
    const workflow = [{ id: "rewrite", type: "llm_rewrite", onError: "fail" }, { ...push, onError }];
    const { env, hook } = fixture({ mode: "workflow", workflow }, [signals[1]]);
    const result = await runAgentCycle(env, { fetchFn: hook(503) });
    assert.equal(result.ok, true);
    assert.match(result.warnings.join(), new RegExp(`${onError}.*503`));
    const article = result.articles[0].article;
    assert.deepEqual([article.body, article.lang], onError === "skip" ? ["Edited b", "zh"] : ["News b", "en"]);
  });
}

test("cron requires durable storage; KV alone retains retrievable article bodies", async () => {
  const { env, store, pages } = fixture();
  await assert.rejects(worker.scheduled({}, { ...env, AGENT_STATE: undefined }), /AGENT_STATE/);
  assert.deepEqual(pages, []);
  const result = await worker.scheduled({}, env);
  assert.deepEqual([result.generated, result.persisted, result.emitted, result.delivered], [2, 2, 2, 0]);
  const { receipts } = JSON.parse(store.get("last_run:news"));
  assert.deepEqual(receipts.map((r) => JSON.parse(store.get(r.articleKey)).record), result.articles);
  assert.equal((await worker.scheduled({}, env)).emitted, 0);
  assert.deepEqual(receipts.map((r) => JSON.parse(store.get(r.articleKey)).record), result.articles);
});

test("a rejected article write blocks the webhook and cursor but retains a recoverable job", async () => {
  const { env, store, models, hooks, hook } = fixture({ mode: "prompt" }, [signals[0]]);
  env.OUTPUT_WEBHOOK_URL = output;
  const save = env.AGENT_STATE.put;
  env.AGENT_STATE.put = async (key, value) => {
    if (key.startsWith("article:")) throw new Error("write failure");
    return save(key, value);
  };
  const failed = await runAgentCycle(env, { fetchFn: hook(200) });
  assert.equal(failed.ok, false);
  assert.deepEqual([failed.generated, failed.persisted, failed.delivered, failed.emitted], [1, 0, 0, 0]);
  assert.equal(store.has("cursor:news"), false);
  assert.equal(hooks.length, 0);
  env.AGENT_STATE.put = save;
  const success = await runAgentCycle(env, { fetchFn: hook(200) });
  assert.deepEqual([success.generated, success.persisted, success.delivered, success.emitted], [0, 1, 1, 1]);
  assert.deepEqual(models, ["a"]);
});

function trigger(env) {
  const token = crypto.randomUUID();
  return worker.fetch(new Request("https://example.org/trigger", {
    method: "POST", headers: { Authorization: `Bearer ${token}` },
  }), { ...env, AGENT_TRIGGER_TOKEN: token });
}

test("manual and cron execution cannot overlap on the same app; error releases the lock", async () => {
  const { env } = fixture();
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const fetchPage = env.BAND_FEED.fetch;
  env.BAND_FEED.fetch = async () => {
    started.resolve();
    return finish.promise;
  };
  const pending = worker.scheduled({}, env);
  await started.promise;
  const overlap = await trigger(env);
  assert.equal(overlap.status, 409);
  assert.match((await overlap.json()).message, /运行中/);
  finish.resolve(new Response(null, { status: 503 }));
  await assert.rejects(pending, /503/);
  env.BAND_FEED.fetch = fetchPage;
  assert.equal((await trigger(env)).ok, true);
});

test("unconfigured explicit provider never uses an unrelated binding; only dry runs preview original language", async () => {
  const { env, store, models } = fixture({ mode: "prompt" }, [signals[0]]);
  env.LLM_PROVIDER = "openai";
  env.AI = { run: assert.fail };
  const dry = await runAgentCycle(env, { dryRun: true });
  assert.equal(dry.articles[0].engine, "deterministic_preview");
  assert.equal(dry.articles[0].article.lang, "en");
  assert.equal(store.size, 0);
  const response = await trigger(env);
  assert.equal(response.status, 502);
  const result = await response.json();
  assert.deepEqual([result.ok, result.emitted, result.failed, result.nextCursor], [false, 0, 1, null]);
  assert.match(result.warnings.join(), /LLM_API_KEY/);
  await assert.rejects(worker.scheduled({}, env), /重试/);
  assert.deepEqual(models, []);
  env.LLM_PROVIDER = "band_feed";
  assert.equal((await worker.scheduled({}, env)).delivered, 0);
  assert.deepEqual(models, ["a"]);
});

test("same-language prompt still runs explicit filtering, editorial and extraction instructions", async () => {
  for (const [cfg, calls] of [
    [{}, 0], [{ skipSameLang: false }, 1], [{ filterPrompt: "keep" }, 1],
    [{ editorialPrompt: "revise" }, 1], [{ extractionSchema: [{ key: "name", type: "string" }] }, 1],
  ]) {
    const { env, models } = fixture({ mode: "prompt", promptConfig: cfg, targetLang: "en" }, [signals[0]]);
    const result = await runAgentCycle(env);
    assert.equal(result.ok, true);
    assert.equal(models.length, calls);
  }
});

test("invalid checkpoint or malformed page fails closed instead of advancing past work", async () => {
  const { env, store, pages } = fixture();
  store.set("state:news", "{");
  await assert.rejects(runAgentCycle(env), SyntaxError);
  assert.deepEqual(pages, []);
  store.clear();
  env.BAND_FEED.fetch = async () => Response.json({ items: [{ title: "No ID" }], nextCursor: "after" });
  await assert.rejects(runAgentCycle(env), /信号页/);
  assert.equal(store.size, 0);
});

test("legacy mirror failure cannot split the authoritative cursor and seen set", async () => {
  const { env, store, pages } = fixture();
  store.set("cursor:news", "before");
  store.set("seen:news", JSON.stringify(["a"]));
  const save = env.AGENT_STATE.put;
  env.AGENT_STATE.put = async (key, value) => {
    if (key === "cursor:news") throw new Error("mirror unavailable");
    return save(key, value);
  };
  const result = await runAgentCycle(env);
  assert.deepEqual(result.articles.map((a) => a.signalId), ["b"]);
  assert.match(result.warnings.join(), /cursor:news/);
  assert.equal(store.get("cursor:news"), "before");
  env.AGENT_STATE.put = save;
  assert.equal((await runAgentCycle(env)).emitted, 0);
  assert.deepEqual(pages, ["before", "after"]);
});

test("a failed gateway cannot silently reroute a required workflow step to Workers AI", async () => {
  const workflow = [{ id: "rewrite", type: "llm_rewrite", onError: "fail" }];
  const { env, models } = fixture({ mode: "workflow", workflow });
  env.LLM_PROVIDER = "band_feed";
  let aiCalls = 0;
  env.AI = { run: async () => { aiCalls += 1; return { body: "unexpected" }; } };
  const binding = env.BAND_FEED.fetch;
  env.BAND_FEED.fetch = async (req) => {
    if (req.method === "POST" && (await req.clone().text()).includes("Story b")) {
      return new Response(null, { status: 503 });
    }
    return binding(req);
  };
  const first = await runAgentCycle(env);
  assert.deepEqual([first.ok, first.emitted, first.nextCursor], [false, 1, null]);
  assert.match(first.warnings.join(), /503/);
  assert.equal(aiCalls, 0);
  env.BAND_FEED.fetch = binding;
  const second = await runAgentCycle(env);
  assert.deepEqual(second.articles.map((r) => r.signalId), ["b"]);
  assert.deepEqual(models, ["a", "b"]);
});
