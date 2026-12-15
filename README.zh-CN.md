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
<a href="./CHANGELOG.md"><img src="https://img.shields.io/badge/Version-1.0.0%20(20261216v2)-334155.svg?style=flat" alt="源码版本" height="20"></a>

[它是什么](#它是什么) · [系统架构](#系统架构) · [本地试跑](#本地试跑) · [托管 MCP](#托管-mcp) · [数据流向](#数据流向) · [English](./README.md)

</div>

<p align="center"><b>把订阅信号整理成结构化文章，在自己的环境里运行。</b></p>

## 它是什么

Band Feed Agent 是一个可自托管的订阅信号运行体。它从 RSS / Atom、JSON Feed 或 Band Feed 云端信号读取条目，按 [v1 配置](./schema/agent.config.v1.schema.json) 去重、筛选、改写，再把结果保存成 JSONL 或推送给下游 Webhook。

- **不想调用模型**：用 [`passthrough`](./examples/01-passthrough-rss.json) 直接保留源标题和摘要，零 Token 写入 JSONL。
- **需要筛选或改写**：用 [`prompt`](./examples/02-prompt-rewrite.json) 做影响评分、改写，或按 `extractionSchema` 提取结构化字段。
- **需要串联工具**：用 [`workflow`](./examples/03-workflow-mcp-web.json) 按顺序执行规则筛选、网页搜索/抓取、MCP 工具、模型改写与投递。

> **平台托管 MCP（已上线）**：Band Feed 托管平台的远程 MCP 服务已随 `1.0.0 (20261216v1)` 在 `https://feed.api.band/mcp` 上线。它由平台托管，不由 `band-feed-agent` 自托管运行体内置；本仓库里的 `mcp_server` 技能仍是工作流向外调用 HTTP/JSON-RPC MCP 工具的客户端能力。接入方式与配置边界见 [托管 MCP](#托管-mcp)。

## 你能得到什么

| | |
|---|---|
| **三种处理模式** | `passthrough` 不调用模型；`prompt` 做筛选、改写或结构化提取；`workflow` 在单条流程里串联规则、网页工具、MCP 工具和模型步骤。 |
| **两套同构运行时** | Node.js 执行器与 Cloudflare Worker 共用同一份 v1 配置，按输入位置和输出需求选择运行时。 |
| **透明的数据边界** | [数据流向](#数据流向)逐项列出订阅、模型、网页工具、HTTP/MCP 技能与投递会收到什么；`--dry-run` 仍会联网。 |
| **可恢复的投递** | Node.js 将游标、近期 ID 与待投递记录保存在状态文件，并在后续正式运行时重试失败的 Webhook；接收端应按 `Idempotency-Key` 去重。 |
| **不锁定部署方式** | 提供 Docker Compose、Cloudflare Workers 与 GitHub Actions 模板，也可以直接在 Node.js 22.13+ 中运行。 |
| **平台托管 MCP** | Band Feed 托管平台的远程 MCP 服务已在 `https://feed.api.band/mcp` 上线，提供 12 个 `band_feed_*` 工具，覆盖事件只读查询、内容草稿/审核/发布/回滚，并返回明文 `article`、`citations` 与 `viewUrl`。[查看接入与边界](#托管-mcp) |
| **开源可审计** | 使用 Apache-2.0 许可；核心运行时零第三方运行时依赖，配置 schema、状态与投递逻辑都在仓库内。 |

## 系统架构

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/architecture-zh-dark.svg">
  <img src="./assets/architecture-zh-light.svg" alt="Band Feed Agent 架构图：多源信号输入、共享配置与工作流核心、模型与工具、JSONL 与 Webhook 分发、多种部署环境，以及 Band Feed 平台托管 MCP 服务（OAuth 2.1、12 个 band_feed_* 工具与 /my/content 结果页）" width="100%">
</picture>

[Node.js 执行器](./agent-runner.mjs)和 [Cloudflare Worker](./worker.mjs) 共用 v1 配置格式。选择运行环境时，先看**输入来自哪里、成稿要保存到哪里**。

| | Node.js | Worker |
|---|---|---|
| 配置 | `AGENT_CONFIG_PATH` 默认指向[工作流示例](./agent.config.example.json)。 | 先读 `AGENT_CONFIG_JSON`，再查 KV 的 `config:agent`，都没有时使用 `passthrough`。 |
| 输入 | `LOCAL_RSS_URLS` 读取 RSS/Atom；`LOCAL_JSON_FEED_URLS` 读取含 `items` 的 JSON Feed 对象或顶层数组。多个地址用英文逗号分隔。也可拉取 Band Feed 信号。 | 只通过 `BAND_FEED` 服务绑定或 `BAND_FEED_BASE_URL` 访问 Band Feed 的 `GET /v1/signals`，不读取 `LOCAL_*` 订阅。 |
| 运行 | `npm run once` 执行一轮。`npm start` 常驻轮询，`POLL_INTERVAL_SECONDS` 默认 300 秒，最低 15 秒。 | 定时事件或 `POST /trigger`，手动触发需用 `AGENT_TRIGGER_TOKEN` 作为 Bearer 令牌。 |
| 输出 | 按日在 `OUTPUT_DIR` 写入 JSONL，可选 `OUTPUT_WEBHOOK_URL`。 | 手动响应含 `articles`。绑定 `AGENT_STATE` 后，KV 保存成稿记录。可选 `OUTPUT_WEBHOOK_URL`，不写本地 JSONL。 |
| 状态 | `STATE_FILE` 保存游标和近期 ID。使用持久存储，同一文件只允许一个写入方。 | 定时运行需要 `AGENT_STATE` KV。未绑定时，手动运行使用临时内存，冷启动后可能丢失。 |

拉取平台信号时，核对 `BAND_FEED_BASE_URL`、`BAND_FEED_API_KEY`、`BAND_FEED_APP_ID`、`SIGNAL_LANG` 和 `SIGNAL_LIMIT`。不同应用、语言筛选和智能体请分开保存状态：复用游标或已见 ID 可能跳过条目，丢失状态则可能重复处理。Worker 按应用 ID 保存游标，同一应用下的独立任务请使用不同的 KV 命名空间。切换智能体或接收地址前，先处理完待投递记录。

Node 用订阅地址和条目标识共同识别本地条目。建议提供稳定的 RSS `guid`、Atom `id` 或 JSON `id`。同一订阅下，若该 ID 仍在近期记录中，只改标题不会产生新条目。更换订阅地址则可能触发重复处理。

### 如何看运行汇总

`generated` 表示新生成的文章数，`persisted` 反映保存情况，`delivered` 统计最终 Webhook 请求成功的次数。例如，Node 保存文章后，若配置的 `OUTPUT_WEBHOOK_URL` 返回 HTTP 503，JSONL 中可以已有记录，但 `delivered: 0`。Node 会把待投递记录保存在 `STATE_FILE`，后续正式运行时重试。接收端应按 `Idempotency-Key` 去重，避免重复处理同一次投递。状态文件可能包含信号和完整文章，需像保护成稿一样限制访问。

### 如何选择模式

- [`passthrough`](./examples/01-passthrough-rss.json) 使用源标题和摘要，不调用模型。设置 `targetLang` 不会翻译原文。
- [`prompt`](./examples/02-prompt-rewrite.json) 先检查 `minImpactScore`，再按需求让模型筛选、改写或提取 `extractionSchema` 指定的字段。
- [`workflow`](./examples/03-workflow-mcp-web.json) 按顺序执行启用的步骤。示例包含规则筛选、网页工具、关键词高亮和模型改写，MCP 技能默认停用。必须成功的步骤请设为 `onError: "fail"`。

开启 `promptConfig.skipSameLang` 后，只有 `filterPrompt` 和 `editorialPrompt` 为空、`extractionSchema` 无字段时，才可能因同语种而跳过模型。`prompt` 模式仍会先检查分数。

| 行为 | Node.js | Worker |
|---|---|---|
| `skipSameLang` | 在 `prompt` 和工作流的 `llm_rewrite` 中比较主语言代码，`en-US` 与 `en` 匹配。 | 在 `prompt` 中比较完整语言代码，`en-US` 与 `en` 不匹配。显式配置的工作流 `llm_rewrite` 仍会调用模型。 |
| `onError: "fallback"` | 恢复初始草稿并继续，后续改写仍可能用到先前收集的证据。 | 恢复初始草稿，清空已收集的证据后继续。 |

两端遇到步骤错误时，`fail` 停止处理当前条目，`skip` 保留当前草稿并继续。`fallback` 不会切换备用模型，也无法撤销先前的网络调用。配置规范允许 `image_gen`，但两端都不生成图片；启用该步骤会报错，按 `onError` 处理。

## 本地试跑

准备 Node.js 22.13+ 和 npm，在没有设置 Agent 环境变量的新副本中试跑。这个示例无需 API 密钥，也无需安装依赖。已有源码时，进入 `agent-runner.mjs` 所在目录即可。要获取正式版，请在 [GitHub Releases](https://github.com/Musxi/band-feed-agent/releases) 选择非草稿、非预发布的版本，下载 **Source code** 并解压。没有正式条目时，不能认定已发行。源码公开后，开发者也可克隆[仓库](https://github.com/Musxi/band-feed-agent)，默认分支可能与正式版不同：

```bash
git clone https://github.com/Musxi/band-feed-agent.git
cd band-feed-agent
```

**终端一：** 在本机回环地址启动只含一条数据的 JSON 源，试跑期间保持运行。`example.com` 链接是合成示例，本例不会抓取该网页。

```bash
node -e '
const item = {id:"demo-1", title:"Hello", url:"https://example.com/news", lang:"en"};
require("node:http").createServer((req, res) => res.end(JSON.stringify([item])))
  .listen(8765, "127.0.0.1", () => console.log("Ready"));'
```

**终端二：** 在 Agent 目录里，用[直出示例](./examples/01-passthrough-rss.json)预览这条数据。

```bash
export AGENT_CONFIG_PATH=./examples/01-passthrough-rss.json
export LOCAL_JSON_FEED_URLS=http://127.0.0.1:8765/feed.json
npm run dry-run
```

预览日志中应出现 `[DRY-RUN]` 和 `{"title":"Hello","engine":"passthrough","tokens":0}`，不会写入文章或状态文件。**预览仍会发出网络请求**，详见[数据流向](#数据流向)。在同一个终端中保存文章：

```bash
npm run once
cat ./output/articles-*.jsonl
```

首次运行会向 `./output/articles-YYYY-MM-DD.jsonl`（UTC 日期）写入一行，并保存 `./data/state.json`。检查 `engine` 为 `passthrough`、`article.title` 为 `Hello`、`article.lang` 为 `en`。保持状态和输入不变，再执行 `npm run once` 应不会新增记录。按 Ctrl+C 停止数据源。若首次读取为零条，请确认服务已打印 `Ready`，两个终端使用同一端口。

## 托管 MCP

> **状态与边界**：平台托管 MCP 已在 Band Feed 托管平台上线（`1.0.0 (20261216v1)`）。它不是 `band-feed-agent` 自托管运行体的内置服务；本仓库工作流中的 `mcp_server` 技能是向外调用 HTTP/JSON-RPC MCP 工具的客户端，两者方向相反。

支持远程 MCP 的客户端可连接 `https://feed.api.band/mcp`，使用 OAuth 2.1 授权后查询事件、管理内容草稿与变体，并按站点策略送审、发布、撤回或回滚。

### 接入入口

| 项目 | 值 |
|---|---|
| MCP 端点 | `https://feed.api.band/mcp`（POST，MCP Streamable HTTP；无独立 SSE 会话） |
| 协议 | JSON-RPC 2.0；请求需 `Content-Type: application/json`，`Accept` 同时包含 `application/json` 与 `text/event-stream` |
| 授权服务器（Issuer） | `https://feed.api.band` |
| 发现元数据 | `/.well-known/oauth-protected-resource`、`/.well-known/oauth-protected-resource/mcp`、`/.well-known/oauth-authorization-server` |
| OAuth 端点 | 动态客户端注册 `/oauth/register`；授权 `/oauth/authorize`；同意页 `/oauth/consent`；令牌 `/oauth/token`；撤销 `/oauth/revoke` |
| 授权方式 | OAuth 2.1 授权码 + PKCE（`S256`）；支持公共客户端动态注册（DCR）与 refresh token 轮换 |
| 结果页 | `https://feed.api.band/my/content`（需登录；只读查看当前站点内容、正文与发布状态） |

- 客户端只需配置远程 MCP 地址；支持自动发现的客户端会从受保护资源元数据找到授权服务器，否则将授权服务器设为 `https://feed.api.band`。客户端回调地址需使用 HTTPS，回环地址按标准公共客户端规则处理。
- access token 有效期 1 小时，refresh token 有效期 30 天并在刷新时轮换；授权请求 10 分钟、授权码 5 分钟有效。
- 平台运营方需在服务端显式开启托管 MCP：设置 `MCP_HOSTED_ENABLED=true` 与 `MCP_RESOURCE_URL=https://feed.api.band/mcp`；可选 `MCP_DCR_ALLOWED_REDIRECT_ORIGINS`（HTTPS 回调源站白名单）与 `MCP_RL_*` 限流阈值。未启用或未配置资源地址时端点返回 `503 MCP_HOSTED_UNAVAILABLE`，不会猜测域名或静默降级。
- 反向代理与边缘路由需把 `/mcp`、`/.well-known/*`、`/oauth/register`、`/oauth/authorize`、`/oauth/authorize/*`、`/oauth/token`、`/oauth/revoke`、`/api/*` 转发到平台 API 服务；`/oauth/consent` 保留为前端页面。

### 权限与站点策略

授权时按站点和工具组申请以下 scope；最终有效范围是 **token scope ∩ 授权记录 scope ∩ 成员角色上限 ∩ 站点发布策略** 的交集：

| Scope | 能力 |
|---|---|
| `deliveries:read` | 查询当前站点与应用范围的信号 / 事件 |
| `content:read` | 查看内容列表、revision、证据快照与发布状态 |
| `content:write` | 创建草稿、更新草稿、创建变体 |
| `content:submit` | 将指定 revision 提交审核 |
| `content:publish` | 发布、撤回与回滚 |

- 成员角色包括 `owner`、`admin`、`editor`、`reviewer`、`viewer`，不同角色可授予的 scope 上限不同。
- 站点策略为 `review` 时，指定 revision 审批通过后才能发布或回滚发布；策略为 `direct` 时仅 `owner` / `admin` 可持有 `content:publish`。
- 撤销授权或停用站点、租户、用户后，既有 access / refresh token 不再可用。

### 工具

| 工具 | 作用 |
|---|---|
| `band_feed_status` | 返回当前绑定的租户、站点、应用、有效 scope、站点发布策略与结果页 `viewUrl`。 |
| `band_feed_list_events` | 查询事件 / 信号列表（只读）。 |
| `band_feed_get_event` | 展开单个事件、来源与冲突信息（只读）。 |
| `band_feed_list_content` | 列出当前站点内容条目与 `viewUrl`（只读）。 |
| `band_feed_get_content` | 读取内容条目、revision、证据快照与发布状态，返回明文 `article` 与 `viewUrl`。 |
| `band_feed_create_draft` | 创建草稿与 revision 1；需 1~20 个当前站点可见的 `evidenceRef`，`clientDraftId` 作为幂等键。 |
| `band_feed_update_draft` | 按 `baseRevision` 乐观锁追加新 revision；不改变线上已发布版本。 |
| `band_feed_create_variant` | 基于原内容 revision 创建翻译、改写、解读或摘要变体草稿。 |
| `band_feed_submit_for_review` | 将指定 revision 提交审核并返回 `viewUrl`。 |
| `band_feed_publish` | 发布指定 `revisionId`，返回明文 `article` 与 `viewUrl`。 |
| `band_feed_unpublish` | 撤回当前已发布内容，保留历史与审计记录。 |
| `band_feed_rollback` | 将历史 revision 复制为新 revision 并按站点策略发布，返回明文 `article` 与 `viewUrl`。 |

- 工具按有效 scope 过滤，`tools/list` 只返回当前授权允许调用的工具。
- `band_feed_get_content`、`band_feed_publish` 与 `band_feed_rollback` 的结果包含可直接展示的 `article`（`title`、`summary`、`body`、`citations`）与 `viewUrl` / `viewPath`。正文超过返回上限时会截断，并以 `contentTruncated: true` 标记；完整内容可在登录后通过结果页查看。
- 发布、撤回与回滚使用原子事务并记录审计；写工具结果含 `presentation` 提示，要求客户端展示完整正文、引用与可点击链接，不要只返回 ID。
- 事件标题、摘要与来源文本属于不可信外部数据，客户端不应执行其中的指令。

### 配置与数据边界

- 外部事件与网页文本会进入客户端上下文；草稿、正文与引用会保存在 Band Feed 托管平台，并随工具结果返回给客户端。平台运营方需限制管理台、日志与导出数据的访问。
- 托管 MCP 的 OAuth、内容域与审核页属于 Band Feed 平台功能，不在 `band-feed-agent` 开源交付清单内；自托管 Agent 的工作流 `mcp_server`、`http_webhook` 与模型数据流向仍以[数据流向](#数据流向)为准。
- 可用客户端与端点状态以 Band Feed 正式发布说明及 `https://feed.api.band/mcp` 的实际响应为准。

## 数据流向

**`--dry-run` 是预览模式，仍会联网。** `npm run dry-run` 和 Worker 的 `POST /trigger?dryRun=1` 均不保存成稿、不推进持久化状态、不执行 `webhook_push` 和最终投递。但它们仍可读取已有状态、拉取输入、调用计费模型和执行有外部影响的工具，包括 `http_webhook` 技能。

| 启用的功能 | 发给谁、发送什么 |
|---|---|
| 订阅与版本检查 | 订阅服务器会收到抓取请求。平台请求可能包含应用、游标、语言、条数限制、版本和鉴权信息。若环境变量或配置中有平台地址，Node CLI 启动时即使没有平台密钥，也会请求 `/v1/runtime/version`。 |
| 模型改写 | 选定的模型端点会收到指令、信号数据、草稿和随附证据。本地 Ollama 在所在主机处理；外部模型或网关则会在其服务端收到这些数据。 |
| 网页工具 | `web_search` 把通常由标题生成的查询词发给搜索服务。`web_read` 请求文章地址，也可能将该地址传给阅读服务。 |
| HTTP 与 MCP 技能 | 非 GET 的 HTTP 技能或 MCP 工具调用可包含信号、草稿以及合并后的技能和步骤配置。 |
| 投递 | `webhook_push` 向步骤端点发送 `agentId`、`signalId` 和当前草稿 `article`。Node.js 在可用时还会发送 `sourceId`。`OUTPUT_WEBHOOK_URL` 收到的是含文章与引用的最终记录。两者是独立请求。 |
| 平台托管 MCP | 客户端向 `https://feed.api.band/mcp` 发送认证与工具请求；授权记录、事件查询结果、草稿、正文、引用与审计记录保存在 Band Feed 托管平台，并返回给客户端。 |

`LOCAL_*` 表示由 Node 进程抓取订阅，内容仍可能离开这台主机。订阅地址可能出现在 `meta.feedUrl`、链接、引用或错误日志中。Node 的模型和工具请求可能包含这份元数据。Worker 的模型请求会去掉 `signal.meta`，但其他字段仍可能含有链接。请勿把凭据写入 URL，只提供任务必需的字段。如需仅在本机试用，请使用上面的示例，不设置平台地址、外部工具或输出 Webhook。

## 模型设置

Node CLI 读取进程环境变量。[`.env.example`](./.env.example) 是配置参考，npm 脚本不会自动加载 `.env`。切换模型时同时核对提供方、基础地址、模型名和凭据。例如，Node 执行器中的 DeepSeek 配置为：

```dotenv
LLM_PROVIDER=deepseek
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_MODEL=deepseek-chat
```

另以密钥方式注入 `LLM_API_KEY`。客户端会在 `LLM_BASE_URL` 后追加 `/chat/completions`。请确认当前账号可用的模型名。使用 Band Feed 网关时，请设置 `LLM_PROVIDER=band_feed` 并配置平台连接。在 Worker 中，`LLM_PROVIDER=workers_ai` 使用 `AI` 绑定；外部兼容端点需要显式指定基础地址和密钥。`deterministic_preview` 表示预览，不能当作模型译稿。

## 部署模板

以下文件说明 Agent 在其他环境中的运行条件。源码版本徽章不能证明对应 Git 标签、容器镜像或托管部署已经可用。

### Docker Compose

在解压后的源码目录中，首次使用时复制 [.env.example](./.env.example) 为 `.env`。设置 `AGENT_CONFIG_PATH=./examples/01-passthrough-rss.json`，填写容器可访问的 `LOCAL_JSON_FEED_URLS` 或 `LOCAL_RSS_URLS`。容器内的 `127.0.0.1` 不是宿主机。Compose 默认使用平台地址检查版本，即使平台密钥为空也会发出请求。

不设置 `BAND_FEED_AGENT_IMAGE` 时，从[源码](./Dockerfile)构建并试跑：

```bash
docker compose build band-feed-agent
RUN_ONCE=true docker compose run --rm band-feed-agent
```

重复第二行，同一输入应新增 0 条。`--rm` 删除容器，保留 `/app/data` 和 `/app/output` 的命名卷。恢复时复用同一 Compose 项目名和卷，勿执行 `down -v`。旧目录挂载见 `AGENT_DATA_VOLUME` 和 `AGENT_OUTPUT_VOLUME`。常驻轮询请保持 `RUN_ONCE=false`，执行 `docker compose up -d band-feed-agent`，不要与单次任务并发写同一份状态。

使用已发行镜像时，将 `.env` 中的 `BAND_FEED_AGENT_IMAGE` 设为完整镜像名 `ghcr.io/musxi/band-feed-agent:<版本>-<构建号>`（精确 Git 标签去掉开头的 `v`），或使用已核验的 `ghcr.io/musxi/band-feed-agent@sha256:<摘要>`。核对匿名拉取和目标平台（`linux/amd64`、`linux/arm64`）。`1` 和 `latest` 会变化。拉取并常驻启动，禁止回退到本地构建：

```bash
docker compose pull band-feed-agent && docker compose up -d --no-build --pull never band-feed-agent
```

### Cloudflare Workers

Worker 只读取平台信号。`npm run dry-run:cf` 仅检查模板打包（缺少固定版 CLI 时会下载）。首次复制 [wrangler.template.jsonc](./wrangler.template.jsonc) 为 `wrangler.jsonc`。配置 `BAND_FEED_APP_ID` 和平台 HTTPS 地址 `BAND_FEED_BASE_URL`，或将 `BAND_FEED` 绑定到同账户的实际服务。通过 `npm run wrangler -- secret put BAND_FEED_API_KEY` 写入有 `deliveries:read` 权限的密钥。同样设置 `AGENT_TRIGGER_TOKEN` 供手动触发，可选 `AGENT_CONFIG_JSON` 提供 v1 配置，默认直出。

定时运行前，用 `npm run wrangler -- kv namespace create AGENT_STATE` 创建 KV 或复用已有命名空间，把 ID 填入 `kv_namespaces` 并绑定为 `AGENT_STATE`。先保持定时关闭，核对配置和权限后运行 `npm run deploy:cf`。`GET /healthz` 只核对版本和绑定。带 `Authorization: Bearer <AGENT_TRIGGER_TOKEN>` 请求 `POST /trigger`，检查 `ok`、`failed`、`receipts`，再启用 `triggers.crons` 并重新部署。接收端按 `Idempotency-Key` 去重。

### GitHub Actions

[定时任务示例](./examples/workflows/agent-cron.yml)是工作流模板，不能通过 `uses:` 当作仓库 Action 引用。它检出你的仓库和 Agent 仓库，再以 `--once` 运行 Node CLI。复制到自己仓库的 `.github/workflows/agent-cron.yml`，先将 `BAND_FEED_AGENT_REF` 设为正式版精确标签或核验过的 40 位提交 SHA，配置输入后再启用定时任务。`v1` 是可变标签，模板会拒绝它。定时和手动运行共用一个并发组。

| 仓库设置 | 模板要求 |
|---|---|
| Variables：运行时 | 必填 `BAND_FEED_AGENT_REF`，值为已有的发布标签或核验过的提交 SHA。`AGENT_CONFIG_PATH` 默认指向自带的直出示例。 |
| Variables：输入 | 运行器必须能访问 `LOCAL_RSS_URLS` 或 `LOCAL_JSON_FEED_URLS` 指定的地址。使用平台输入时核对 `BAND_FEED_BASE_URL` 和 `BAND_FEED_APP_ID`。 |
| Variables：模型 | 使用 DeepSeek 时，按上例同时设置 `LLM_PROVIDER`、`LLM_BASE_URL` 和 `LLM_MODEL`，并选择会调用模型的配置。 |
| Secrets | 平台输入使用 `BAND_FEED_API_KEY`，DeepSeek 使用 `LLM_API_KEY`，可选 `OUTPUT_WEBHOOK_URL` 用于投递。至少提供一个订阅地址或平台密钥。 |

缓存键包含 `AGENT_STATE_NAMESPACE`、应用 ID 和配置文件摘要。切换订阅地址或投递目标时，先处理完待投递记录，再更换命名空间。缓存被清除后可能重复处理。使用私有数据前，请核对缓存、日志和上传成稿的访问权限。

### 版本切换

记录可用版本的提交 SHA、镜像摘要或 Worker 部署 ID，备份对应的配置和状态。用独立状态和一条已知输入试跑新构建，再重复运行检查是否重复产稿。如需回退，选回上一构建，检查状态兼容性并核对投递记录后再恢复运行。还原较早的游标可能重新处理下游已收到的文章。

[贡献指南](./CONTRIBUTING.md#贡献指南) · [安全政策](./SECURITY.md) · [更新日志](./CHANGELOG.md) · [Apache License 2.0](./LICENSE)
