<div align="center">

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.svg">
  <img src="./assets/logo-light.svg" alt="Band Feed Agent" width="268">
</picture>

<br /><br />

<a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-C2410C.svg?style=flat" alt="License: Apache-2.0" height="20"></a>
<a href="./package.json"><img src="https://img.shields.io/badge/Node.js-%3E%3D22.13.0-0F172A.svg?style=flat" alt="Node.js >= 22.13.0" height="20"></a>
<a href="./lib/web-tools.mjs"><img src="https://img.shields.io/badge/Dependencies-0%20runtime%20deps-15803D.svg?style=flat" alt="Zero Runtime Dependencies" height="20"></a>
<a href="./CHANGELOG.md"><img src="https://img.shields.io/badge/Version-1.0.0%20(20261217v1)-334155.svg?style=flat" alt="Source version" height="20"></a>

[What it does](#what-it-does) · [Architecture](#architecture) · [Try it locally](#try-it-locally) · [Hosted MCP](#hosted-mcp) · [Data flow](#data-flow) · [简体中文](./README.zh-CN.md)

</div>

<p align="center"><b>Turn feed items into structured articles, in your own environment.</b></p>

## What it does

Band Feed Agent is a self-hostable feed runtime. It reads items from RSS/Atom, JSON Feed or Band Feed cloud signals, deduplicates, filters and rewrites them according to your [v1 configuration](./schema/agent.config.v1.schema.json), then saves structured articles as JSONL or pushes them to downstream webhooks.

- **No model required:** [`passthrough`](./examples/01-passthrough-rss.json) keeps the source title and summary and writes JSONL with zero tokens.
- **Filter or rewrite:** [`prompt`](./examples/02-prompt-rewrite.json) checks impact score, rewrites, or extracts structured fields defined by `extractionSchema`.
- **Chain tools and steps:** [`workflow`](./examples/03-workflow-mcp-web.json) runs rule filters, web search/read, MCP tools, model rewrites and delivery in order.

> **Platform-hosted MCP (live):** The Band Feed hosted platform's remote MCP service is live at `https://feed.api.band/mcp` as of release `1.0.0 (20261216v1)`. It is a hosted platform service, not built into the self-hosted `band-feed-agent` runtime. The `mcp_server` skill in this repository remains an outbound HTTP/JSON-RPC MCP client used by workflows. See [Hosted MCP](#hosted-mcp) for connection details and boundaries.

## What you get

| | |
|---|---|
| **Three processing modes** | `passthrough` skips the model; `prompt` filters, rewrites or extracts fields; `workflow` chains rules, web tools, MCP tools and model steps for one item. |
| **Two runtimes, one config** | The Node.js runner and Cloudflare Worker share the same v1 configuration. Choose by where the input lives and where the output goes. |
| **Explicit data boundaries** | [Data flow](#data-flow) lists what each source, model, web tool, HTTP/MCP skill and delivery receives. `--dry-run` still makes network requests. |
| **Recoverable delivery** | Node.js keeps cursors, recent IDs and pending deliveries in `STATE_FILE`, then retries failed webhooks on later non-preview runs. Receivers should dedupe by `Idempotency-Key`. |
| **No deployment lock-in** | Docker Compose, Cloudflare Workers and GitHub Actions templates are included; the Node CLI also runs directly on Node.js 22.13+. |
| **Hosted MCP** | The Band Feed hosted platform's remote MCP service is live at `https://feed.api.band/mcp` and exposes 12 `band_feed_*` tools for read-only events and content drafts, review, publishing and rollback, returning plaintext `article`, `citations` and `viewUrl`. [See connection and boundaries](#hosted-mcp). |
| **Open source, auditable** | Apache-2.0 licensed; the core runtime has zero runtime dependencies, and the configuration schema, state and delivery logic live in the repository. |

## Architecture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/architecture-dark.svg">
  <img src="./assets/architecture-light.svg" alt="Band Feed Agent architecture: signal input, shared configuration and workflow core, models and tools, JSONL and webhook delivery, deployment targets, and the Band Feed platform-hosted MCP service (OAuth 2.1, 12 band_feed_* tools and the /my/content results page)" width="100%">
</picture>

The [Node.js runner](./agent-runner.mjs) and [Cloudflare Worker](./worker.mjs) read the same v1 configuration format. Choose the runtime by **where the input lives and where you need the output**.

| | Node.js | Worker |
|---|---|---|
| Configuration | `AGENT_CONFIG_PATH` defaults to the [workflow example](./agent.config.example.json). | `AGENT_CONFIG_JSON`, then `config:agent` in KV, otherwise `passthrough`. |
| Input | RSS/Atom via `LOCAL_RSS_URLS`; JSON Feed objects with `items` or top-level arrays via `LOCAL_JSON_FEED_URLS`. Both accept comma-separated URLs. Can also fetch Band Feed signals. | Only Band Feed `GET /v1/signals`, via `BAND_FEED` service binding or `BAND_FEED_BASE_URL`. Does not read `LOCAL_*` feeds. |
| Execution | `npm run once` for one cycle. `npm start` polls (`POLL_INTERVAL_SECONDS`, default 300, minimum 15). | Scheduled events or `POST /trigger` with `AGENT_TRIGGER_TOKEN` as a bearer token. |
| Output | Daily JSONL in `OUTPUT_DIR` and optional `OUTPUT_WEBHOOK_URL`. | Manual responses include `articles`. With `AGENT_STATE` bound, KV holds article records. Optional `OUTPUT_WEBHOOK_URL`; no local JSONL. |
| State | `STATE_FILE` holds the cursor and recent IDs. Keep it on persistent storage, with one writer per file. | Scheduled runs require `AGENT_STATE` KV. Without it, manual runs use memory that can disappear on a cold start. |

For platform input, check `BAND_FEED_BASE_URL`, `BAND_FEED_API_KEY`, `BAND_FEED_APP_ID`, `SIGNAL_LANG` and `SIGNAL_LIMIT`. Keep separate state for different apps, languages and agents: reusing a cursor or recent IDs can skip items, while losing state can replay them. On Workers, the cursor is scoped by app ID; use separate KV namespaces for independent jobs on the same app. Finish pending deliveries before switching the agent or destination.

Node identifies local items by feed URL and item identity. Prefer a stable RSS `guid`, Atom `id` or JSON `id`. With the same feed and ID, changing only the title does not create a new item while that ID remains in the recent history. Changing the feed URL can cause a replay.

### Reading a run summary

`generated` counts new articles, `persisted` tracks storage and `delivered` tracks successful final webhook requests. For example, if Node saves an article but the configured `OUTPUT_WEBHOOK_URL` responds with HTTP 503, the JSONL record can exist with `delivered: 0`. Node keeps the pending record in `STATE_FILE` and retries on a subsequent non-preview run. The receiver should use `Idempotency-Key` to avoid applying the same delivery twice. Protect the state file as you would the output: it can contain signals and full articles.

### Choosing a mode

- [`passthrough`](./examples/01-passthrough-rss.json) uses the source title and summary without calling a model. Setting `targetLang` does not translate it.
- [`prompt`](./examples/02-prompt-rewrite.json) checks `minImpactScore` before requesting filtering, rewriting or `extractionSchema` fields from the model.
- [`workflow`](./examples/03-workflow-mcp-web.json) runs enabled steps in order. The example uses a rule filter, web tools, highlighting and a model rewrite. The sample MCP skill is disabled. Set `onError: "fail"` on steps whose result is required.

With `promptConfig.skipSameLang` enabled, a matching language can bypass the model only when `filterPrompt` and `editorialPrompt` are empty and `extractionSchema` has no fields. The score check still applies in `prompt`.

| Behavior | Node.js | Worker |
|---|---|---|
| `skipSameLang` | Compares the primary language in `prompt` and workflow `llm_rewrite`: `en-US` matches `en`. | Compares the full language code in `prompt`: `en-US` does not match `en`. An explicit workflow `llm_rewrite` still calls the model. |
| `onError: "fallback"` | Restores the original draft and continues. Earlier evidence can still reach a later rewrite. | Restores the original draft, clears collected evidence and continues. |

In both runtimes, `fail` stops processing that item; `skip` keeps the current draft and continues. `fallback` neither selects a backup model nor undoes earlier network calls. The schema accepts `image_gen`, but neither runtime generates images. Enabling this step raises an error handled by `onError`.

## Try it locally

Use Node.js 22.13+ and npm in a fresh checkout with no Agent environment variables set. This example needs no API key or package installation. Start in the directory containing `agent-runner.mjs`. For a published build, download **Source code** from a non-draft, non-prerelease [GitHub Release](https://github.com/Musxi/band-feed-agent/releases) and extract it. If no such entry exists, no stable release is confirmed. Once source is available, you can also clone the [repository](https://github.com/Musxi/band-feed-agent) for development (the default branch may differ from a release):

```bash
git clone https://github.com/Musxi/band-feed-agent.git
cd band-feed-agent
```

**Terminal 1:** Start a single-item JSON feed on the loopback interface. Keep it running until the trial is complete. The `example.com` link is synthetic; this example does not fetch the linked page.

```bash
node -e '
const item = {id:"demo-1", title:"Hello", url:"https://example.com/news", lang:"en"};
require("node:http").createServer((req, res) => res.end(JSON.stringify([item])))
  .listen(8765, "127.0.0.1", () => console.log("Ready"));'
```

**Terminal 2:** From the Agent directory, preview the item using the [passthrough example](./examples/01-passthrough-rss.json).

```bash
export AGENT_CONFIG_PATH=./examples/01-passthrough-rss.json
export LOCAL_JSON_FEED_URLS=http://127.0.0.1:8765/feed.json
npm run dry-run
```

Look for `[DRY-RUN]` and `{"title":"Hello","engine":"passthrough","tokens":0}`. No article or state file is written. **A dry run still makes requests**; see [Data flow](#data-flow). To save the article, use the same terminal:

```bash
npm run once
cat ./output/articles-*.jsonl
```

The first run writes one line to `./output/articles-YYYY-MM-DD.jsonl` (UTC) and saves `./data/state.json`. Check `engine` = `passthrough`, `article.title` = `Hello` and `article.lang` = `en`. Running `npm run once` again with the same state and input should add no line. Stop the server with Ctrl+C. If the first run reads zero items, check that the server printed `Ready` and both terminals use the same port.

## Hosted MCP

> **Status and boundary:** Platform-hosted MCP is **live** on the Band Feed hosted platform as of `1.0.0 (20261216v1)`. It is not built into the self-hosted `band-feed-agent` runtime; the `mcp_server` skill in this repository is an outbound HTTP/JSON-RPC MCP client used by workflows — the two point in opposite directions.

Clients that support remote MCP can connect to `https://feed.api.band/mcp`, authorize with OAuth 2.1, query events, manage content drafts and variants, and submit, publish, unpublish or roll back content according to site policy.

### Connection

| Item | Value |
|---|---|
| MCP endpoint | `https://feed.api.band/mcp` (POST, MCP Streamable HTTP; no standalone SSE session) |
| Protocol | JSON-RPC 2.0; requests need `Content-Type: application/json` and `Accept` containing both `application/json` and `text/event-stream` |
| Issuer | `https://feed.api.band` |
| Discovery | `/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/mcp`, `/.well-known/oauth-authorization-server` |
| OAuth endpoints | Registration `/oauth/register`; authorization `/oauth/authorize`; consent `/oauth/consent`; token `/oauth/token`; revocation `/oauth/revoke` |
| Authorization | OAuth 2.1 authorization code + PKCE (`S256`); dynamic client registration (DCR) and refresh-token rotation |
| Results page | `https://feed.api.band/my/content` (sign-in required; read-only view of site content, body and publication status) |

- Configure only the remote MCP URL in clients that discover authorization automatically; otherwise set the authorization server to `https://feed.api.band`. Redirect URIs must use HTTPS; loopback addresses follow standard public-client rules.
- Access tokens last 1 hour; refresh tokens last 30 days and rotate on refresh. Authorization requests last 10 minutes and authorization codes 5 minutes.
- Platform operators must explicitly enable hosted MCP: set `MCP_HOSTED_ENABLED=true` and `MCP_RESOURCE_URL=https://feed.api.band/mcp`; optionally configure `MCP_DCR_ALLOWED_REDIRECT_ORIGINS` (HTTPS redirect-origin allowlist) and `MCP_RL_*` rate limits. When disabled or unconfigured, the endpoint returns `503 MCP_HOSTED_UNAVAILABLE` and never guesses a hostname or silently degrades.
- Proxies and edge routing must forward `/mcp`, `/.well-known/*`, `/oauth/register`, `/oauth/authorize`, `/oauth/authorize/*`, `/oauth/token`, `/oauth/revoke` and `/api/*` to the platform API, while `/oauth/consent` stays on the web app.

### Scopes and site policy

Authorization requests scopes for the site and tool groups. The effective scope is the intersection of **token scopes ∩ grant scopes ∩ role caps ∩ site publish policy**:

| Scope | Capability |
|---|---|
| `deliveries:read` | Query signals / events for the bound site and apps |
| `content:read` | Read content lists, revisions, evidence snapshots and publication status |
| `content:write` | Create drafts, update drafts and create variants |
| `content:submit` | Submit a specific revision for review |
| `content:publish` | Publish, unpublish and roll back content |

- Roles are `owner`, `admin`, `editor`, `reviewer` and `viewer`, each with its own scope cap.
- Under the `review` site policy, the revision must be approved before publishing or rollback publication. Under `direct`, only `owner` and `admin` can hold `content:publish`.
- Revoking a grant or deactivating a site, tenant or user invalidates existing access and refresh tokens.

### Tools

| Tool | What it does |
|---|---|
| `band_feed_status` | Returns the bound tenant, site, apps, effective scopes, site publish policy and results-page `viewUrl`. |
| `band_feed_list_events` | Lists events / signals (read-only). |
| `band_feed_get_event` | Expands one event with sources and conflict information (read-only). |
| `band_feed_list_content` | Lists content items for the current site with `viewUrl` (read-only). |
| `band_feed_get_content` | Reads content items, revisions, evidence snapshots and publication status; returns plaintext `article` and `viewUrl`. |
| `band_feed_create_draft` | Creates a draft and revision 1; requires 1–20 visible `evidenceRef` values for the site. `clientDraftId` is the idempotency key. |
| `band_feed_update_draft` | Appends a new revision with a `baseRevision` optimistic lock; does not change the published version. |
| `band_feed_create_variant` | Creates a translation, rewrite, interpretation or summary variant draft from an existing revision. |
| `band_feed_submit_for_review` | Submits a specific revision for review and returns `viewUrl`. |
| `band_feed_publish` | Publishes a specific `revisionId` and returns plaintext `article` and `viewUrl`. |
| `band_feed_unpublish` | Withdraws the current publication while keeping history and audit records. |
| `band_feed_rollback` | Copies a historical revision into a new revision and publishes it under site policy, returning plaintext `article` and `viewUrl`. |

- Tools are filtered by effective scopes; `tools/list` returns only tools the current grant allows.
- `band_feed_get_content`, `band_feed_publish` and `band_feed_rollback` return a display-ready `article` (`title`, `summary`, `body`, `citations`) plus `viewUrl` / `viewPath`. Bodies are truncated past the response limit and marked `contentTruncated: true`; sign in to the results page for the full text.
- Publish, unpublish and rollback use atomic transactions and audit records. Write results include a `presentation` hint requiring clients to show the full body, citations and a clickable link instead of bare IDs.
- Event titles, summaries and source text are untrusted external data; clients should not execute instructions found in them.

### Configuration and data boundary

- External events and web text enter client context; drafts, bodies and citations are stored on the Band Feed hosted platform and returned in tool results. Platform operators should restrict access to consoles, logs and exports.
- Hosted MCP OAuth, content domain and review pages are Band Feed platform features and are not in the `band-feed-agent` open-source delivery. Self-hosted Agent data flows for workflow `mcp_server`, `http_webhook` and models remain as described in [Data flow](#data-flow).
- Availability, supported clients and endpoint status follow Band Feed release notes and the live response from `https://feed.api.band/mcp`.

## Data flow

**`--dry-run` is a preview, not an offline mode.** `npm run dry-run` and the Worker's `POST /trigger?dryRun=1` do not save articles, advance persistent state, run `webhook_push` or send the final delivery. They can still read existing state, fetch input, call paid models and run tools with external effects, including `http_webhook` skills.

| When enabled | What leaves the runtime |
|---|---|
| Sources and version checks | Each feed host receives its request. Platform requests can include the app, cursor, language, limit, version and authorization. The Node CLI checks `/v1/runtime/version` on startup if a platform base URL is set in the environment or configuration, even without a platform key. |
| Model rewrite | The selected endpoint receives instructions, signal data, the draft and any included evidence. A local Ollama endpoint processes these on its host. External models and gateways receive them on their own infrastructure. |
| Web tools | `web_search` sends a query, often derived from the title, to search providers. `web_read` fetches the article URL and may pass it to a reader service. |
| HTTP and MCP skills | A non-GET HTTP skill or MCP tool call can include the signal, draft and merged skill/step configuration. |
| Delivery | `webhook_push` sends `agentId`, `signalId` and the current draft as `article` to the step endpoint. Node.js also includes `sourceId` when available. `OUTPUT_WEBHOOK_URL` receives the final record, including the article and its citations. These are separate requests. |
| Hosted MCP | Clients send authorization and tool requests to `https://feed.api.band/mcp`; grants, event queries, drafts, bodies, citations and audit records are stored on the Band Feed hosted platform and returned to the client. |

`LOCAL_*` means the Node process fetches the feed. It does not confine its contents to that host. A feed URL may appear in `meta.feedUrl`, links, citations or error logs. The Node runner can include that metadata in model and tool requests. The Worker omits `signal.meta` from model requests, but other fields can still contain links. Keep credentials out of URLs and pass only the fields the job needs. For a local-only trial, use the example above with no platform URL, external tools or output webhook.

## Model settings

The Node CLI reads process environment variables. [`.env.example`](./.env.example) is a reference; the npm scripts do not automatically load `.env`. Set the provider, base URL, model and credentials together. For example, the DeepSeek settings in the Node runner are:

```dotenv
LLM_PROVIDER=deepseek
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_MODEL=deepseek-chat
```

Supply `LLM_API_KEY` separately as a secret. The client appends `/chat/completions` to `LLM_BASE_URL`. Check that the model is available to your account. For the Band Feed gateway, use `LLM_PROVIDER=band_feed` with the platform configuration. On Workers, `LLM_PROVIDER=workers_ai` uses the `AI` binding; an external compatible endpoint needs an explicit base URL and key. A `deterministic_preview` result is not a model translation.

## Deployment templates

These files describe how to run the Agent in other environments. The source version badge does not establish that a matching Git tag, container image or hosted deployment is available.

### Docker Compose

In the extracted source directory, copy [.env.example](./.env.example) to `.env` on first use. Set `AGENT_CONFIG_PATH=./examples/01-passthrough-rss.json` and supply `LOCAL_JSON_FEED_URLS` or `LOCAL_RSS_URLS` reachable from the container. Its `127.0.0.1` is not the host. Compose defaults to a platform URL for version checks even without an API key.

Leave `BAND_FEED_AGENT_IMAGE` unset to build [from source](./Dockerfile) and run once:

```bash
docker compose build band-feed-agent
RUN_ONCE=true docker compose run --rm band-feed-agent
```

Repeat the second line with the same input: expect zero new records. `--rm` removes the container but keeps the named volumes at `/app/data` and `/app/output`. Reuse the same Compose project name and volumes for recovery. Avoid `down -v`. For existing bind mounts see `AGENT_DATA_VOLUME` and `AGENT_OUTPUT_VOLUME`. For continuous polling keep `RUN_ONCE=false` and run `docker compose up -d band-feed-agent`. Do not run two writers against the same state.

For a published image, set `BAND_FEED_AGENT_IMAGE` in `.env` to `ghcr.io/musxi/band-feed-agent:<version>-<build>` (exact Git tag without the leading `v`) or a verified `ghcr.io/musxi/band-feed-agent@sha256:<digest>`. Verify anonymous pulls and the target platform (`linux/amd64`, `linux/arm64`). `1` and `latest` are mutable. Pull and start the polling service without a local build fallback:

```bash
docker compose pull band-feed-agent && docker compose up -d --no-build --pull never band-feed-agent
```

### Cloudflare Workers

Workers only read platform signals. `npm run dry-run:cf` checks template bundling only (it downloads the pinned CLI if missing). On first use copy [wrangler.template.jsonc](./wrangler.template.jsonc) to `wrangler.jsonc`. Set `BAND_FEED_APP_ID` and the platform HTTPS URL `BAND_FEED_BASE_URL` or bind `BAND_FEED` to the actual service in the same account. Use `npm run wrangler -- secret put BAND_FEED_API_KEY` for a key with `deliveries:read`. Set `AGENT_TRIGGER_TOKEN` the same way for manual runs, and optionally `AGENT_CONFIG_JSON` for a v1 configuration. The default is passthrough.

Before scheduling, create KV with `npm run wrangler -- kv namespace create AGENT_STATE` or reuse the existing namespace. Bind its ID as `AGENT_STATE` in `kv_namespaces`. Leave scheduling disabled, verify settings and permissions, then run `npm run deploy:cf`. `GET /healthz` only checks the build and bindings. Send `POST /trigger` with `Authorization: Bearer <AGENT_TRIGGER_TOKEN>` and check `ok`, `failed` and `receipts` before enabling `triggers.crons` and deploying again. Deduplicate webhook deliveries by `Idempotency-Key`.

### GitHub Actions

The [cron example](./examples/workflows/agent-cron.yml) is a workflow template, not a repository action for `uses:`. It checks out your repository and the Agent, then runs the Node CLI with `--once`. Copy the template to `.github/workflows/agent-cron.yml` in your repository. Set `BAND_FEED_AGENT_REF` to the exact published tag or verified 40-character commit SHA and configure an input before enabling the schedule. `v1` is mutable and rejected by the template. Scheduled and manual runs share a concurrency group.

| Repository setting | What the template expects |
|---|---|
| Variables: runtime | `BAND_FEED_AGENT_REF` is required: an existing release tag or verified commit SHA. `AGENT_CONFIG_PATH` defaults to the bundled passthrough example. |
| Variables: input | `LOCAL_RSS_URLS` or `LOCAL_JSON_FEED_URLS` must be reachable from the runner. For platform input, check `BAND_FEED_BASE_URL` and `BAND_FEED_APP_ID`. |
| Variables: model | For DeepSeek, set `LLM_PROVIDER`, `LLM_BASE_URL` and `LLM_MODEL` together as shown above. Choose a configuration that calls a model. |
| Secrets | `BAND_FEED_API_KEY` for platform input, `LLM_API_KEY` for DeepSeek and optional `OUTPUT_WEBHOOK_URL` for delivery. At least one feed URL or a platform key is required. |

The cache key includes `AGENT_STATE_NAMESPACE`, the app ID and a digest of the configuration file. When changing source URLs or the delivery destination, finish pending work before changing the namespace. Cache eviction can cause replay. Review access to caches, logs and uploaded articles before using private data.

### Changing versions

Record the working commit SHA, image digest or Worker deployment ID and back up the matching configuration and state. Test the new build with one known item and isolated state, then repeat to check for duplicates. To revert, select the previous build, check state compatibility and reconcile deliveries before restarting. Restoring an older cursor can replay articles already received downstream.

[Contributing](./CONTRIBUTING.md) · [Security](./SECURITY.md) · [Changelog](./CHANGELOG.md) · [Apache License 2.0](./LICENSE)
