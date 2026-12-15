# Security Policy

## Supported Versions

| Version | Build | Status |
|---|---|---|
| `1.x` | `20261207v1`+ | Supported |

Verify each new release before updating. Pin a container digest or an exact build tag. For the scheduled workflow, set `BAND_FEED_AGENT_REF` to a verified full commit SHA or exact release tag. Docker `:1` and Git `v1` are mutable.

---

## Reporting a Vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.**

Report security issues privately via **GitHub Private Vulnerability Reporting**:

- https://github.com/Musxi/band-feed-agent/security/advisories/new

Include reproduction steps, affected files or runtime (`agent-runner.mjs`, `worker.mjs`, or `lib/web-tools.mjs`), and impact assessment when possible.

---

## Security Boundaries & Threat Model

### 1. Outbound Skill, Webhook, and Web Tool Endpoints (SSRF Protection)

- **Cloudflare Workers (`worker.mjs`) & Web Tools (`lib/web-tools.mjs`)**: Enforce strict SSRF guards against loopback, link-local, RFC1918 private IPv4 ranges, `.local` / `.internal` hostnames, non-`http(s):` protocols, and embedded URL credentials (`user:pass@host`). Redirects are validated hop-by-hop (`safeFetch` in `lib/web-tools.mjs`), with bounded timeouts and streaming payload caps.
- **Node.js / Docker (`agent-runner.mjs`)**: Outbound skill endpoints (`http_webhook`, `mcp_server`) and workflow `webhook_push` steps block private network hosts by default unless explicitly opted in via `allowPrivateNetwork: true` in the skill/step configuration (or `ALLOW_PRIVATE_WEBHOOK=true` for `OUTPUT_WEBHOOK_URL`).

### 2. Operator-Configured Local Feed Inputs (`LOCAL_RSS_URLS` & `LOCAL_JSON_FEED_URLS`)

- `LOCAL_RSS_URLS` and `LOCAL_JSON_FEED_URLS` are **trusted operator-configured inputs** intended for self-hosted RSS/Atom feeds and internal JSON Feed endpoints (for example, corporate intranets or local aggregators).
- Therefore, private network hosts are **allowed by default** for `LOCAL_RSS_URLS` and `LOCAL_JSON_FEED_URLS`, while remaining protected by:
  - Strict `http:` / `https:` protocol enforcement;
  - Rejection of URLs containing embedded username/password credentials;
  - Hard request timeout (15s) and response size cap (2MB).

### 3. Credential Hygiene

- **Never hardcode secrets** (`BAND_FEED_API_KEY`, `LLM_API_KEY`, `AGENT_TRIGGER_TOKEN`, `OUTPUT_WEBHOOK_URL`, or third-party search/reader keys) inside `agent.config.json`, `wrangler.jsonc`, or committed files.
- Always inject credentials via:
  - `.env` / runtime environment variables (Node.js & Docker Compose);
  - `npm run wrangler -- secret put ...` (Cloudflare Workers);
  - GitHub Repository Secrets (GitHub Actions);
  - `authTokenEnvKey` references inside skill definitions rather than literal header tokens.
- Keep `AGENT_TRIGGER_TOKEN` configured in Cloudflare Workers; `POST /trigger` rejects unauthenticated external requests by default when the token is unset.
