# Changelog

All notable changes to **Band Feed Agent** are documented in this file.

Version format: `<semver> (<YYYYMMDD>v<seq>)` (e.g. `1.0.0 (20261207v1)`). Within the `1.x` line, backward compatibility with `agent.config.v1` is preserved; Docker tags `:1` / Git tags `v1` track compatible updates while exact build tags enable immediate rollback.

## 1.0.0 (20261216v2)

### Changed
- Document platform-hosted MCP in both READMEs, architecture diagrams and deployment notes: live at `https://feed.api.band/mcp` with `1.0.0 (20261216v1)`, OAuth 2.1 with DCR/PKCE, scopes and site policy, 12 `band_feed_*` tools, plaintext article/citations/viewUrl results and the `/my/content` page. Hosted MCP is a Band Feed platform service and is not bundled in the self-hosted Agent runtime; the workflow `mcp_server` skill remains an outbound MCP client.

## 1.0.0 (20261207v1)

Source build of **Band Feed Agent**. Check [GitHub Releases](https://github.com/Musxi/band-feed-agent/releases) for published builds. Node.js and Workers share a v1 configuration format but have different inputs, storage and execution options.

### Added
- **Runtimes**:
  - `agent-runner.mjs`: Zero-dependency Node.js 22.13+ runner with pure functional `createRuntimeOptions(overrides)` API, side-effect-free ESM import support, `--once` / `--dry-run` / `--check-update` modes, and daemon polling.
  - `worker.mjs`: Pure Web Standard Cloudflare Workers runtime with Cron triggers, optional `AGENT_STATE` KV persistence, `BAND_FEED` Service Binding, optional Workers AI binding, `/healthz`, `/version`, and token-protected `POST /trigger`.
- **Three Execution Modes**: `passthrough` (0-token direct output), `prompt` (anti-injection sandwich prompt + structured JSON extraction), and `workflow` (`rule_filter`, `skill_call`, `mcp_tool`, `llm_rewrite`, `webhook_push` with per-step `onError` policies).
- **Local & Platform Inputs**: Both runtimes read Band Feed signals (`GET /v1/signals`). Node.js also supports `LOCAL_RSS_URLS` (RSS/Atom), and `LOCAL_JSON_FEED_URLS` (JSON Feed v1.1 & top-level JSON arrays) with protocol/credential validation, 15s timeouts, and 2MB response caps.
- **Built-in Web Tools (`lib/web-tools.mjs`)**: Auto-built zero-dependency web search (`Bing/Google News RSS`, `SearXNG`, `Tavily`, `Brave`, `Exa`) and layered web reading (`L1 static`, `Jina Reader`, `Cloudflare Browser Rendering`, `Firecrawl`) with hop-by-hop SSRF protection.
- **Schema & Tiered Examples**: Auto-generated `schema/agent.config.v1.schema.json` plus tiered configuration examples (`examples/01-passthrough-rss.json`, `examples/02-prompt-rewrite.json`, `examples/03-workflow-mcp-web.json`) and GitHub Actions template (`examples/workflows/agent-cron.yml`).
- **Containers, Governance & Docs**: Multi-arch `Dockerfile` (non-root `node` permissions & OCI labels), `docker-compose.yml` (with optional `search` / `browser` profiles), `LICENSE` (Apache-2.0), `SECURITY.md`, `CONTRIBUTING.md`, `.env.example`, and bilingual documentation (`README.md`, `README.zh-CN.md`).
