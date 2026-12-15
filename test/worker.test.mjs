import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import worker, {
  AGENT_BUILD_VERSION,
  AGENT_DISPLAY_VERSION,
  AGENT_VERSION,
  runAgentCycle,
} from "../worker.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");

test("worker.mjs 严格纯 Web Standard（零 node:* 导入）且版本常量一致", () => {
  const pkg = JSON.parse(readFileSync(resolve(ROOT_DIR, "package.json"), "utf8"));
  const src = readFileSync(resolve(ROOT_DIR, "worker.mjs"), "utf8");

  assert.doesNotMatch(src, /\bfrom\s+["']node:/);
  assert.doesNotMatch(src, /\brequire\(\s*["']node:/);
  assert.equal(AGENT_VERSION, pkg.version);
  assert.equal(AGENT_BUILD_VERSION, pkg.buildVersion);
  assert.equal(AGENT_DISPLAY_VERSION, `${pkg.version} (${pkg.buildVersion})`);
});

test("GET /healthz 与 POST /trigger 鉴权、KV 游标和 runAgentCycle 确定性运行", async () => {
  const kvStore = new Map();
  const mockKv = {
    async get(key) {
      return kvStore.get(key) ?? null;
    },
    async put(key, value) {
      kvStore.set(key, value);
    },
  };

  let signalFetchCount = 0;
  const mockBinding = {
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === "/v1/signals") {
        signalFetchCount += 1;
        return new Response(
          JSON.stringify({
            ok: true,
            items: [
              {
                id: "sig_worker_1",
                clusterId: "cl_worker_1",
                title: "Cloudflare Worker Native Signal",
                summary: "Zero-dependency isomorphic runtime verification.",
                url: "https://example.com/worker-1",
                lang: "en",
                impactScore: 90,
                tags: ["Cloudflare", "AI"],
                citations: [{ url: "https://example.com/worker-1", label: "Example" }],
              },
            ],
            nextCursor: "cur_20261204_1",
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              "X-Band-Feed-Version": AGENT_DISPLAY_VERSION,
              "X-Band-Feed-Min-Agent-Version": AGENT_VERSION,
            },
          },
        );
      }
      return new Response("Not Found", { status: 404 });
    },
  };

  const baseEnv = {
    BAND_FEED: mockBinding,
    BAND_FEED_API_KEY: "sk_bf_test_placeholder",
    BAND_FEED_APP_ID: "app_test",
    AGENT_STATE: mockKv,
    AGENT_CONFIG_JSON: JSON.stringify({
      schemaVersion: 1,
      agent: {
        id: "agt_worker_test",
        name: "Worker Test Agent",
        mode: "passthrough",
        executionMode: "local",
        targetLang: "zh",
        promptConfig: {},
        workflow: [],
        skills: [],
      },
    }),
  };

  const healthRes = await worker.fetch(new Request("https://agent.example.workers.dev/healthz"), baseEnv);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.service, "band-feed-agent");
  assert.equal(healthJson.runtime, "cloudflare-workers");
  assert.equal(healthJson.displayVersion, AGENT_DISPLAY_VERSION);
  assert.equal(healthJson.kvBound, true);
  assert.equal(healthJson.serviceBindingBound, true);

  // 未配置 AGENT_TRIGGER_TOKEN -> 503
  const missingTokRes = await worker.fetch(
    new Request("https://agent.example.workers.dev/trigger", { method: "POST" }),
    baseEnv,
  );
  assert.equal(missingTokRes.status, 503);

  // 错误令牌 -> 403
  const securedEnv = { ...baseEnv, AGENT_TRIGGER_TOKEN: "test-trigger-token" };
  const badTokRes = await worker.fetch(
    new Request("https://agent.example.workers.dev/trigger", {
      method: "POST",
      headers: { Authorization: "Bearer wrong-token" },
    }),
    securedEnv,
  );
  assert.equal(badTokRes.status, 403);

  // 正确令牌 dryRun=1 -> 200，不写 KV 游标
  const okDryRes = await worker.fetch(
    new Request("https://agent.example.workers.dev/trigger?dryRun=1", {
      method: "POST",
      headers: { Authorization: "Bearer test-trigger-token" },
    }),
    securedEnv,
  );
  assert.equal(okDryRes.status, 200);
  const okDryJson = await okDryRes.json();
  assert.equal(okDryJson.ok, true);
  assert.equal(okDryJson.emitted, 1);
  assert.equal(okDryJson.transport, "service_binding");
  assert.equal(kvStore.has("cursor:app_test"), false);

  // 正式 runAgentCycle -> 写入 KV 游标与去重集合，二次执行幂等
  const firstRun = await runAgentCycle(securedEnv, { trigger: "test" });
  assert.equal(firstRun.ok, true);
  assert.equal(firstRun.storage, "kv");
  assert.equal(firstRun.emitted, 1);
  assert.equal(kvStore.get("cursor:app_test"), "cur_20261204_1");

  const secondRun = await runAgentCycle(securedEnv, { trigger: "test" });
  assert.equal(secondRun.emitted, 0);
  assert.ok(signalFetchCount >= 3);
});
