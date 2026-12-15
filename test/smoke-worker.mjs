import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";

// npm exec exposes its temporary tools via PATH; don't install them in the checkout.
const require = createRequire(import.meta.url);
const { Miniflare, Response, convertV4MiniflareOptions } = require(require.resolve("miniflare", {
  paths: process.env.PATH.split(delimiter),
}));

test("the bundled Worker retries only the failed delivery after a cold start", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agent-worker-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const file of ["package.json", "worker.mjs", "lib", "wrangler.template.jsonc"]) {
    cpSync(file, join(dir, file), { recursive: true });
  }
  execFileSync("npm", ["run", "dry-run:cf", "--", "--outdir", "dist"], {
    cwd: dir, stdio: "inherit", timeout: 120_000,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
  const config = JSON.parse(readFileSync(join(dir, "wrangler.template.jsonc"), "utf8")
    .replace(/^\s*\/\/.*$/gm, ""));
  const compatibilityDate = config.compatibility_date;
  const token = randomUUID();
  const pages = [];
  const attempts = [];
  const items = ["a", "b"].map((id) => ({ id, title: `Story ${id}`, lang: "en" }));
  const agent = {
    name: "agent", compatibilityDate, modules: true,
    modulesRoot: join(dir, "dist"),
    scriptPath: join(dir, "dist", config.main.replace(/\.mjs$/, ".js")),
    kvNamespaces: ["AGENT_STATE"],
    bindings: {
      ...config.vars,
      BAND_FEED_BASE_URL: "https://feed.example.org",
      BAND_FEED_API_KEY: randomUUID(),
      AGENT_TRIGGER_TOKEN: token,
      OUTPUT_WEBHOOK_URL: "https://sink.example.org/articles",
    },
    async outboundService(req) {
      const url = new URL(req.url);
      if (url.pathname === "/v1/signals") {
        const cursor = url.searchParams.get("since");
        pages.push(cursor);
        return Response.json({ items: cursor ? [] : items, nextCursor: "after" });
      }
      assert.equal(req.url, "https://sink.example.org/articles");
      const record = await req.json();
      attempts.push({ record, key: req.headers.get("Idempotency-Key") });
      return new Response(null, { status: attempts.length === 2 ? 503 : 204 });
    },
  };
  // Dispatch a real scheduled event through a service binding. The agent itself
  // loads exactly the deploy bundle, without a test wrapper hiding bad exports.
  const clock = {
    name: "clock", compatibilityDate, modules: true,
    compatibilityFlags: ["service_binding_extra_handlers"],
    serviceBindings: { AGENT: "agent" },
    script: `export default {
      async fetch(req, env) {
        if (new URL(req.url).pathname === "/tick") {
          return Response.json(await env.AGENT.scheduled({ cron: "*/15 * * * *" }));
        }
        return env.AGENT.fetch(req);
      }
    }`,
  };
  const start = () => new Miniflare(convertV4MiniflareOptions({
    host: "127.0.0.1", resourcePersistencePath: join(dir, "kv"), workers: [clock, agent],
  }));
  let mf = start();
  t.after(() => mf.dispose());
  const trigger = () => mf.dispatchFetch("http://localhost/trigger", {
    method: "POST", headers: { Authorization: `Bearer ${token}` },
  });
  const health = await mf.dispatchFetch("http://localhost/healthz");
  assert.equal(health.status, 200);
  assert.equal((await health.json()).kvBound, true);
  const first = await trigger();
  assert.equal(first.status, 502);
  const partial = await first.json();
  assert.deepEqual([partial.ok, partial.persisted, partial.delivered, partial.failed], [false, 2, 1, 1]);
  assert.deepEqual(partial.articles.map((row) => row.signalId), ["a"]);

  await mf.dispose();
  mf = start();
  const tick = await mf.dispatchFetch("http://localhost/tick");
  assert.equal((await tick.json()).outcome, "ok");
  const last = await trigger();
  assert.equal(last.status, 200);
  assert.equal((await last.json()).emitted, 0);
  assert.deepEqual(pages, [null, "after"]);
  assert.deepEqual(attempts.map(({ record }) => record.article.title), ["Story a", "Story b", "Story b"]);
  assert.ok(attempts[1].key);
  assert.notEqual(attempts[0].key, attempts[1].key);
  assert.deepEqual(attempts[1], attempts[2]);
});
