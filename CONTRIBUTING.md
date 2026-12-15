# Contributing to Band Feed Agent

[简体中文](#贡献指南)

This repository contains the standalone Agent. [Node.js](./agent-runner.mjs) and [Workers](./worker.mjs) share the [v1 configuration format](./schema/agent.config.v1.schema.json) but have different inputs, storage and deployment requirements. State which runtime you tested.

We welcome fixes to feed parsing, model and tool integrations, delivery, documentation and tests. Keep the runtime free of third-party npm dependencies. Site-specific scrapers and private business connectors belong outside the Agent. Report security issues through the [security policy](./SECURITY.md).

## How public changes reach upstream

The public tree is synchronized **from upstream**. Merging a public PR does not automatically copy it back.

1. **Contributor:** Open a focused PR against `main` with a reproduction, expected result, affected runtimes and test evidence. Include a regression test for a bug. Never include secrets, `.env`, private feeds or personal paths.
2. **Reviewing maintainer:** Take responsibility for carrying the change upstream. Reference the public PR and preserve attribution. Apply the accepted changes and tests to the upstream Agent source, regenerate affected artifacts, and confirm the upstream integration on the public PR before the next sync. Contributors do not need upstream access.
3. **Maintainer running the sync:** Compare the public `main` changes since the last verified sync with the outgoing files, including deletions, renames and file modes. If the baseline cannot be verified or any publicly changed path differs, stop. Reconcile it upstream, rerun checks and verify that the outgoing tree preserves the contribution before retrying. Keep unrelated edits to those paths for a later sync. Do not force an overwrite.

Do not edit [`lib/web-tools.mjs`](./lib/web-tools.mjs) or [`schema/agent.config.v1.schema.json`](./schema/agent.config.v1.schema.json) directly. For changes to either generated file, provide an example and a test or expected output. A maintainer updates the upstream source and regenerates the file.

## Local checks

Use Node.js 22.13+ and npm from the Agent root:

```bash
node --check agent-runner.mjs
node --check worker.mjs
node --check lib/web-tools.mjs
npm test
```

For runtime changes, run the [local example](./README.md#try-it-locally) or exercise the affected entry point with synthetic input. Check the resulting record and repeat with the same state. For deployment changes, report the environment and actual startup result separately from build or bundle checks. List any checks you could not run. Update both READMEs when behavior, options or requirements change.

Contributions are licensed under the [Apache License 2.0](./LICENSE).

## 贡献指南

本仓库只包含独立 Agent。[Node.js](./agent-runner.mjs) 与 [Workers](./worker.mjs) 共用 [v1 配置格式](./schema/agent.config.v1.schema.json)，但输入、存储和部署条件不同。请注明实测的运行环境。

欢迎改进订阅解析、模型与工具集成、投递、文档和测试。请保持运行时不依赖第三方 npm 包。特定站点的抓取逻辑和私有业务连接器请放在 Agent 之外。安全问题按[安全政策](./SECURITY.md)反馈。

### 公开 PR 如何回流

代码从上游单向同步到公开仓库。合并公开 PR 不会自动把改动带回上游。

1. **贡献者**：向 `main` 提交范围明确的 PR，写明复现步骤、预期结果、受影响的运行环境和验证证据。修复问题时附回归测试。不要包含密钥、`.env`、私有订阅或个人路径。
2. **评审维护者**：负责回流。引用公开 PR，保留作者署名，将采纳的改动和测试移入上游 Agent 源码，重新生成受影响的文件，并在下一次同步前到公开 PR 中确认已回流。贡献者无需访问上游仓库。
3. **执行同步的维护者**：对照上次可核验的同步基线，逐一核对公开 `main` 上改过的路径与待同步文件，包括删除、重命名和文件模式变化。若基线无法核验，或这些路径上有任何差异，先停止同步。在上游处理差异并重跑检查，确认待同步内容保留了公开贡献后再重试。同一路径的其他改动留待后续同步，不要强制覆盖。

请勿直接编辑生成文件 [`lib/web-tools.mjs`](./lib/web-tools.mjs) 和 [`schema/agent.config.v1.schema.json`](./schema/agent.config.v1.schema.json)。如需修改，请提供示例和测试或预期输出，由维护者更新上游源码并重新生成。

### 本地检查

在 Agent 根目录使用 Node.js 22.13+ 和 npm 运行[上面的检查命令](#local-checks)。运行时有改动时，请跑通[本地示例](./README.zh-CN.md#本地试跑)，或用合成输入验证受影响的入口。检查产出记录，再复用相同状态重跑。涉及部署时，分别列出环境、实际启动结果和构建或打包结果。注明未能完成的检查。行为、选项或运行要求有变化时，同步更新两份 README。

贡献采用 [Apache License 2.0](./LICENSE) 许可。
