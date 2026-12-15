import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  AGENT_BUILD_VERSION,
  AGENT_DISPLAY_VERSION,
  AGENT_VERSION,
  assertEndpointAllowed,
  createRuntimeOptions,
  fetchLocalJsonFeedSignals,
  fetchLocalRssSignals,
  loadAgentSpec,
  normalizeSignalItem,
  processSignalWithAgent,
  runCycle,
} from "../agent-runner.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");

test("ESM 导入 agent-runner.mjs 零副作用且版本常量与 package.json 一致", () => {
  const pkg = JSON.parse(readFileSync(resolve(ROOT_DIR, "package.json"), "utf8"));
  assert.equal(AGENT_VERSION, pkg.version);
  assert.equal(AGENT_BUILD_VERSION, pkg.buildVersion);
  assert.equal(AGENT_DISPLAY_VERSION, `${pkg.version} (${pkg.buildVersion})`);

  const isolatedDir = mkdtempSync(join(tmpdir(), "bfa-import-check-"));
  try {
    const runnerUrl = pathToFileURL(resolve(ROOT_DIR, "agent-runner.mjs")).href;
    const stdout = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import * as m from ${JSON.stringify(runnerUrl)}; console.log(m.AGENT_DISPLAY_VERSION);`,
      ],
      { cwd: isolatedDir, encoding: "utf8" },
    );
    assert.equal(stdout.trim(), AGENT_DISPLAY_VERSION);
    assert.equal(existsSync(join(isolatedDir, "data")), false);
    assert.equal(existsSync(join(isolatedDir, "output")), false);
  } finally {
    rmSync(isolatedDir, { recursive: true, force: true });
  }
});

test("createRuntimeOptions 支持显式覆盖且缺省回退 env / argv", () => {
  const opts = createRuntimeOptions({
    env: {
      AGENT_CONFIG_PATH: "./examples/01-passthrough-rss.json",
      BAND_FEED_APP_ID: "env-app",
      LOCAL_RSS_URLS: "http://127.0.0.1:8080/a.xml, https://example.com/b.xml",
      LOCAL_JSON_FEED_URLS: "http://localhost:9000/feed.json",
      POLL_INTERVAL_SECONDS: "10",
    },
    argv: ["--once", "--dry-run"],
    bandFeedAppId: "override-app",
    dryRun: false,
  });

  assert.equal(opts.runOnce, true);
  assert.equal(opts.dryRun, false);
  assert.equal(opts.bandFeedAppId, "override-app");
  assert.equal(opts.pollIntervalSeconds, 15);
  assert.deepEqual(opts.localRssUrls, ["http://127.0.0.1:8080/a.xml", "https://example.com/b.xml"]);
  assert.deepEqual(opts.localJsonFeedUrls, ["http://localhost:9000/feed.json"]);
});

test("processSignalWithAgent 支持 passthrough 与 workflow (rule_filter + builtin)", async () => {
  const passthroughAgent = loadAgentSpec(resolve(ROOT_DIR, "examples/01-passthrough-rss.json"));
  const baseSignal = normalizeSignalItem({
    id: "sig_pass_1",
    title: "Node 22 Ships Native Test Runner",
    summary: "Zero external dependencies required for test suites.",
    url: "https://nodejs.org/en/blog/node-22",
    lang: "en",
    impactScore: 82,
    tags: ["Node", "AI"],
  });

  const passOut = await processSignalWithAgent(passthroughAgent, baseSignal);
  assert.equal(passOut.ok, true);
  assert.equal(passOut.dropped, false);
  assert.equal(passOut.engine, "passthrough");
  assert.equal(passOut.tokens, 0);
  assert.equal(passOut.article.title, "Node 22 Ships Native Test Runner");

  const workflowAgent = {
    id: "agt_wf_test",
    name: "Workflow Test Agent",
    mode: "workflow",
    targetLang: "zh",
    promptConfig: {},
    skills: [
      {
        id: "sk_hl",
        name: "Highlight",
        type: "builtin",
        enabled: true,
        builtinAction: "keyword_highlight",
        allowPrivateNetwork: false,
        config: { keywords: ["AI"] },
      },
      {
        id: "sk_read",
        name: "Web Read",
        type: "builtin",
        enabled: true,
        builtinAction: "web_read",
        allowPrivateNetwork: false,
        config: { providers: ["static_http"], applyToDraftBody: true },
      },
    ],
    workflow: [
      {
        id: "step_filter",
        name: "Rule Gate",
        type: "rule_filter",
        enabled: true,
        onError: "fail",
        config: { minImpactScore: 50, excludeKeywords: ["sponsored"] },
      },
      {
        id: "step_read",
        name: "Read Article",
        type: "skill_call",
        enabled: true,
        skillId: "sk_read",
        onError: "skip",
        config: {},
      },
      {
        id: "step_hl",
        name: "Highlight",
        type: "skill_call",
        enabled: true,
        skillId: "sk_hl",
        onError: "skip",
        config: {},
      },
    ],
  };

  const droppedLowScore = await processSignalWithAgent(workflowAgent, { ...baseSignal, impactScore: 20 });
  assert.equal(droppedLowScore.dropped, true);
  assert.equal(droppedLowScore.article, null);

  const droppedKeyword = await processSignalWithAgent(workflowAgent, {
    ...baseSignal,
    title: "Sponsored AI Promo",
  });
  assert.equal(droppedKeyword.dropped, true);

  const mockFetch = async () =>
    new Response(
      "<html><head><title>Deep Article</title></head><body><article><h1>AI Edge Runtime</h1><p>This AI runtime runs cleanly with zero native dependencies across edge workers and local containers.</p></article></body></html>",
      { status: 200, headers: { "content-type": "text/html" } },
    );

  const wfOut = await processSignalWithAgent(
    workflowAgent,
    {
      ...baseSignal,
      url: "https://93.184.216.34/article",
      canonicalUrl: "https://93.184.216.34/article",
    },
    { fetchFn: mockFetch, silent: true },
  );

  assert.equal(wfOut.ok, true);
  assert.equal(wfOut.dropped, false);
  assert.equal(wfOut.engine, "workflow");
  assert.match(wfOut.article.body, /\*\*AI\*\*/);
  assert.ok(wfOut.article.citations.length >= 1);
});

test("fetchLocalRssSignals 与 fetchLocalJsonFeedSignals 归一化（v1.1 + 顶层数组 + 允许内网 + 拒绝非法协议/凭据）", async () => {
  const seenFetchUrls = [];
  const mockFetch = async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    seenFetchUrls.push(url);

    if (url === "http://127.0.0.1:8080/rss.xml") {
      return new Response(
        `<?xml version="1.0"?>
        <rss><channel>
          <item>
            <title>Local RSS Signal</title>
            <link>http://127.0.0.1:8080/posts/1</link>
            <description>Internal RSS item summary.</description>
          </item>
        </channel></rss>`,
        { status: 200, headers: { "content-type": "application/xml" } },
      );
    }

    if (url === "http://localhost:9000/v1-1.json") {
      return new Response(
        JSON.stringify({
          version: "https://jsonfeed.org/version/1.1",
          title: "Internal Engineering Wire",
          language: "en",
          items: [
            {
              id: "jf-101",
              url: "https://eng.example.com/posts/101",
              title: "JSON Feed v1.1 Item",
              content_text: "Structured feed item delivered over local JSON Feed.",
              tags: ["Engineering", "JSONFeed"],
              impactScore: 88,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/feed+json" } },
      );
    }

    if (url === "http://192.168.1.50/array-feed.json") {
      return new Response(
        JSON.stringify([
          {
            title: "Top-Level Array Item",
            summary: "Array-based neutral JSON feed item.",
            link: "https://array.example.com/a1",
            lang: "zh",
            score: 75,
            keywords: ["ArrayFeed"],
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    return new Response("Not Found", { status: 404 });
  };

  const warnings = [];
  const logger = (level, msg, extra) => {
    if (level === "WARN") warnings.push({ msg, extra });
  };

  // 允许内网，拒绝非 http(s) 与内嵌凭据
  assert.throws(() => assertEndpointAllowed("file:///etc/passwd", true), /不支持的协议/);
  assert.throws(() => assertEndpointAllowed("ftp://example.com/feed.json", true), /不支持的协议/);
  assert.throws(() => assertEndpointAllowed("http://user:secret@127.0.0.1/feed.json", true), /认证凭据/);

  const rssSignals = await fetchLocalRssSignals({
    localRssUrls: [
      "http://127.0.0.1:8080/rss.xml",
      "file:///etc/passwd",
      "http://admin:pass@127.0.0.1/rss.xml",
    ],
    fetchFn: mockFetch,
    logger,
    bandFeedAppId: "app_local",
  });

  assert.equal(rssSignals.length, 1);
  assert.equal(rssSignals[0].title, "Local RSS Signal");
  assert.equal(rssSignals[0].appId, "app_local");
  assert.deepEqual(rssSignals[0].tags, ["local-rss"]);
  assert.equal(rssSignals[0].citations[0].url, "http://127.0.0.1:8080/posts/1");

  const jsonSignals = await fetchLocalJsonFeedSignals({
    localJsonFeedUrls: [
      "http://localhost:9000/v1-1.json",
      "http://192.168.1.50/array-feed.json",
      "ftp://internal.local/feed.json",
      "https://tok:pass@feed.example.com/feed.json",
    ],
    fetchFn: mockFetch,
    logger,
    bandFeedAppId: "app_local",
  });

  assert.equal(jsonSignals.length, 2);
  assert.equal(jsonSignals[0].id, "jf-101");
  assert.equal(jsonSignals[0].sourceName, "Internal Engineering Wire");
  assert.equal(jsonSignals[0].lang, "en");
  assert.equal(jsonSignals[0].impactScore, 88);
  assert.deepEqual(jsonSignals[0].tags, ["Engineering", "JSONFeed"]);
  assert.equal(jsonSignals[0].citations[0].url, "https://eng.example.com/posts/101");

  assert.equal(jsonSignals[1].title, "Top-Level Array Item");
  assert.equal(jsonSignals[1].lang, "zh");
  assert.equal(jsonSignals[1].impactScore, 75);
  assert.deepEqual(jsonSignals[1].tags, ["ArrayFeed"]);

  // 非 http(s) 与含凭据 URL 均在发起网络请求前被拦截
  assert.deepEqual(seenFetchUrls, [
    "http://127.0.0.1:8080/rss.xml",
    "http://localhost:9000/v1-1.json",
    "http://192.168.1.50/array-feed.json",
  ]);
  assert.ok(warnings.length >= 4);
});

test("fetchLocalJsonFeedSignals 拒绝超过 2MB 响应体", async () => {
  const warnings = [];
  const hugePayload = "x".repeat(2 * 1024 * 1024 + 64);
  const mockFetch = async () =>
    new Response(hugePayload, {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  const signals = await fetchLocalJsonFeedSignals({
    localJsonFeedUrls: ["http://127.0.0.1:8080/huge.json"],
    fetchFn: mockFetch,
    logger: (level, msg) => {
      if (level === "WARN") warnings.push(msg);
    },
  });

  assert.equal(signals.length, 0);
  assert.equal(warnings.length, 1);
});

test("runCycle 端到端消费本地 JSON Feed、落盘 JSONL 并通过 state.json 幂等去重", async () => {
  const workDir = mkdtempSync(join(tmpdir(), "bfa-cycle-"));
  try {
    const stateFile = join(workDir, "data/state.json");
    const outputDir = join(workDir, "output");
    const agent = loadAgentSpec(resolve(ROOT_DIR, "examples/01-passthrough-rss.json"));

    const mockFetch = async () =>
      new Response(
        JSON.stringify([
          {
            id: "cycle-sig-1",
            title: "Deterministic Local Feed Entry",
            summary: "Persisted once and deduplicated on subsequent cycles.",
            url: "https://example.com/cycle-1",
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );

    const opts = createRuntimeOptions({
      stateFile,
      outputDir,
      localJsonFeedUrls: ["http://127.0.0.1:8080/feed.json"],
      fetchFn: mockFetch,
      silent: true,
    });

    const first = await runCycle(agent, opts);
    assert.equal(first.ok, true);
    assert.equal(first.localJsonFeedCount, 1);
    assert.equal(first.emitted, 1);
    assert.ok(existsSync(stateFile));

    const day = new Date().toISOString().slice(0, 10);
    const jsonlPath = join(outputDir, `articles-${day}.jsonl`);
    assert.ok(existsSync(jsonlPath));
    const lines = readFileSync(jsonlPath, "utf8").trim().split("\n");
    assert.equal(lines.length, 1);
    assert.equal(JSON.parse(lines[0]).signalId, "cycle-sig-1");

    const second = await runCycle(agent, opts);
    assert.equal(second.processed, 0);
    assert.equal(second.emitted, 0);

    const customUaOpts = createRuntimeOptions({
      env: { AGENT_USER_AGENT: "AcmeAgent/2.0" },
      silent: true,
    });
    assert.equal(customUaOpts.userAgent, "AcmeAgent/2.0");
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});
