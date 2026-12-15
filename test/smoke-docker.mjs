import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("image defaults, Compose failure recovery and persistent output", (t) => {
  const project = `agent-smoke-${randomUUID()}`;
  const service = "band-feed-agent";
  const source = `${project}-source`;
  // Use only the checked-in example, not a developer's .env, sources or mounts.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(PATH|HOME|USER|TMPDIR|XDG_RUNTIME_DIR|DOCKER_.*|BUILDX_.*)$/.test(key)));
  const docker = (...args) => execFileSync("docker", args, {
    env, encoding: "utf8", timeout: args.includes("build") ? 240_000 : 45_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const compose = (...args) => docker("compose", "-p", project, "--env-file", ".env.example",
    "-f", "docker-compose.yml", ...args);
  const run = (...args) => compose("run", "--rm", "--no-deps", "-T", "--pull", "never", ...args);

  env.LLM_PROVIDER = "deepseek";
  const config = JSON.parse(compose("config", "--format", "json")).services[service];
  assert.equal(config.environment.RUN_ONCE, "false");
  assert.equal(config.environment.LLM_PROVIDER, "deepseek");
  assert.equal(config.environment.LLM_BASE_URL, "");
  assert.equal(config.environment.LLM_MODEL, "");
  assert.equal(config.environment.BAND_FEED_API_KEY, "");
  t.after(() => compose("down", "--volumes", "--rmi", "local"));
  compose("build", service);
  const image = `${project}-${service}`;
  assert.equal(docker("run", "--rm", "--network", "none", "--pull", "never", image, "cat", "/app/LICENSE"),
    readFileSync("LICENSE", "utf8"));
  const once = (...args) => docker("run", "--rm", "--network", "none", "--pull", "never",
    "-e", "RUN_ONCE=true", ...args, image);
  assert.match(once(), /"processed":0/);
  assert.throws(() => once("-e", "AGENT_CONFIG_PATH=/missing.json"),
    (err) => err.status === 1 && `${err.stdout}${err.stderr}`.includes("/missing.json"));

  // The HTTP source and the CLI use a private Compose network, with no host ports.
  env.AGENT_CONFIG_PATH = "./examples/01-passthrough-rss.json";
  env.BAND_FEED_BASE_URL = `http://${source}:8080`;
  env.BAND_FEED_API_KEY = randomUUID();
  env.RUN_ONCE = "true";
  compose("run", "--detach", "--no-deps", "--name", source, "--pull", "never",
    service, "node", "-e", `
      const item = { id: "demo", title: "Hello", lang: "en", summary: "Sample" };
      require("node:http").createServer((req, res) => {
        const page = req.url.startsWith("/v1/signals") ? { items: [item], nextCursor: "after" } : {};
        res.end(JSON.stringify(page));
      }).listen(8080);
    `);
  try {
    assert.throws(() => run("-e", "OUTPUT_DIR=/app/agent.config.json", service),
      (err) => err.status === 1 && /EEXIST|ENOTDIR/.test(`${err.stdout}${err.stderr}`));
    assert.match(run(service), /"emitted":1/);
    assert.match(run(service), /"processed":0/);
    const lines = run(service, "sh", "-c", "cat /app/output/articles-*.jsonl").trim().split("\n");
    assert.equal(lines.length, 1);
    const record = JSON.parse(lines[0]);
    assert.deepEqual([record.signalId, record.article.title, record.engine], ["demo", "Hello", "passthrough"]);
    assert.equal(JSON.parse(run(service, "cat", "/app/data/state.json")).cursor, "after");
  } finally {
    docker("rm", "-f", source);
  }
});
