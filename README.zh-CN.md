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
<a href="./CHANGELOG.md"><img src="https://img.shields.io/badge/Version-1.0.0%20(20261215v1)-334155.svg?style=flat" alt="源码版本" height="20"></a>

[本地试跑](#本地试跑) · [系统全景架构](#系统全景架构) · [数据流向](#数据流向) · [English](./README.md)

</div>

**Band Feed Agent** 把订阅条目整理成结构化文章。用 Node.js 就能直接保存为 JSON Lines，无需调用模型。也可以通过 [v1 配置](./schema/agent.config.v1.schema.json) 增加筛选、改写和工具调用。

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

## 系统全景架构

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

## 数据流向

**`--dry-run` 是预览模式，仍会联网。** `npm run dry-run` 和 Worker 的 `POST /trigger?dryRun=1` 均不保存成稿、不推进持久化状态、不执行 `webhook_push` 和最终投递。但它们仍可读取已有状态、拉取输入、调用计费模型和执行有外部影响的工具，包括 `http_webhook` 技能。

| 启用的功能 | 发给谁、发送什么 |
|---|---|
| 订阅与版本检查 | 订阅服务器会收到抓取请求。平台请求可能包含应用、游标、语言、条数限制、版本和鉴权信息。若环境变量或配置中有平台地址，Node CLI 启动时即使没有平台密钥，也会请求 `/v1/runtime/version`。 |
| 模型改写 | 选定的模型端点会收到指令、信号数据、草稿和随附证据。本地 Ollama 在所在主机处理；外部模型或网关则会在其服务端收到这些数据。 |
| 网页工具 | `web_search` 把通常由标题生成的查询词发给搜索服务。`web_read` 请求文章地址，也可能将该地址传给阅读服务。 |
| HTTP 与 MCP 技能 | 非 GET 的 HTTP 技能或 MCP 工具调用可包含信号、草稿以及合并后的技能和步骤配置。 |
| 投递 | `webhook_push` 向步骤端点发送 `agentId`、`signalId` 和当前草稿 `article`。Node.js 在可用时还会发送 `sourceId`。`OUTPUT_WEBHOOK_URL` 收到的是含文章与引用的最终记录。两者是独立请求。 |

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

记录可用版本的提交 SHA、镜像摘要或 Worker 部署 ID，备份对应的配置和状态。用独立状态和一条已知输入试跑候选版本，再重复运行检查是否重复产稿。如需回退，选回上一构建，检查状态兼容性并核对投递记录后再恢复运行。还原较早的游标可能重新处理下游已收到的文章。

[贡献指南](./CONTRIBUTING.md#贡献指南) · [安全政策](./SECURITY.md) · [更新日志](./CHANGELOG.md) · [Apache License 2.0](./LICENSE)
