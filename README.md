<div align="center">

# 🔁 Codex2DSH v1.0

**把 Codex（OpenAI Codex CLI / Desktop）的 MCP 服务器、技能、全局指令、记忆、会话历史与配置，一键安全迁移到 DeepSeek Harness（DSH）—— 原生契合 DSH 视觉体系，既可作为 DSH 插件内置运行，也可通过 `codex2dsh ui` 启动本地独立工作台。**

[![npm version](https://img.shields.io/npm/v/codex2dsh?style=for-the-badge&logo=npm&logoColor=white)](https://www.npmjs.com/package/codex2dsh)
[![npm downloads](https://img.shields.io/npm/dm/codex2dsh?style=for-the-badge&logo=npm&logoColor=white)](https://www.npmjs.com/package/codex2dsh)
[![CI](https://img.shields.io/github/actions/workflow/status/BigBlueBaby/codex2dsh/ci.yml?style=for-the-badge&logo=githubactions&logoColor=white)](https://github.com/BigBlueBaby/codex2dsh/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](LICENSE)
[![Node.js >= 22.19](https://img.shields.io/badge/Node.js-%3E%3D22.19-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](package.json)
[![dsh >= 0.1.x](https://img.shields.io/badge/dsh-%3E%3D0.1.x%20%7C%200.3.x-4176E6?style=for-the-badge)](docs/01-总体架构.md)

**简体中文** · [English](README.en.md)

[🖥️ 快速开始](#-快速开始) · [✨ v1.0 核心能力](#-v10-核心能力) · [⌨️ CLI 用法](#️-cli-用法) · [🔒 安全边界](#-安全边界) · [❓ 常见问题](#-常见问题) · [📚 文档](#-文档)

</div>

> **一句话**：Codex 里的配置与积累是你的个人资产，不是平台牢笼。`codex2dsh v1.0` 全面适配 **Codex `0.179+`**（`.jsonl.zst` 压缩会话、HTTP MCP、`env_vars`、`memories_v2`）与 **DSH `0.3.x`**（`settings.section`、`local-bundles` 防覆写挂载、`~/.dsh/skills` 优先目录、会话 v4 格式），全程 **源码只读、预览优先、进度实时、报错完整可复制**。

---

## 🖥️ 快速开始

### 方式一：作为 DSH 插件安装（推荐）

```bash
# DSH Desktop 用户（desktop profile）：
dsh plugin --profile desktop add codex2dsh

# DSH CLI / Web profile 用户：
dsh plugin --profile web add codex2dsh
```

重启 DSH 后，打开 **设置 → Codex 迁移**（DSH 0.3 独立导航项，同时兼容 **设置 → 插件 → codex2dsh** 与旧版 `0.1.x` 标签页）。

### 方式二：零安装启动本地可视化工作台（无需先开 DSH）

```bash
npx codex2dsh ui
# 默认打开 http://127.0.0.1:3456（支持 --port、--codex-home、--dsh-home）
```

> 本地工作台与 DSH 插件共用同一套前端界面与后端引擎，内置亮/暗双主题与中英双语切换；在需要关闭 DSH 执行坏帧修复（`repair-titles`）或工作区归组（`regroup`）时尤为方便。

---

## ✨ v1.0 核心能力

| 模块 | 能力亮点 |
| --- | --- |
| 🎨 **原生 DSH 风格工作台** | 全面接入 `--dsw-alias-*` 设计令牌，自动适配 DSH 明暗双主题；顶部 6 格 KPI 资产概览 + 6 个清晰功能页 + 内联确认（无弹窗打断） |
| ⚡ **一键批量迁移 & 诊断台** | 真实百分比进度条、逐步骤保留结果与报错（绝不覆盖前一步失败原因）；持久「执行输出与诊断日志」支持历史回看、状态筛选与一键「复制诊断报告」 |
| 🔌 **MCP 服务器迁移（stdio + HTTP）** | 完整解析 `config.toml` 多行 `args`、`enabled`、`url`、`bearer_token_env_var`、`http_headers`、`env_http_headers`、`env_vars`、`cwd`、`tool_timeout_sec`；自动排除运行时与 `enabled=false`；动态 Token 自动渲染为 `!!js` 表达式；支持随迁本地工具目录并重写路径 |
| 🛡️ **DSH 0.3 独立 Local Bundle 挂载** | 一键写入 `profiles/<profile>/local-bundles/codex2dsh-mcp` 并自动备份登记到 `package.json`，**彻底避免 DSH 设置页保存时覆写 `cordis.patch.yml` 导致 MCP 丢失** |
| 🧩 **技能转换（全资源随迁）** | 支持落盘到 `~/.dsh/skills`（DSH 0.3 最高优先级 rank 400）或 `~/.agents/skills`（多代理共享）；二进制安全复制 `scripts/`、`references/`、`assets/` 等全部附属目录；支持前缀排除、自动补全 frontmatter、消歧结果二次运行幂等跳过 |
| 📜 **全局指令适配** | 合并 `AGENTS.md` / `instructions.md` → `$DSH_HOME/AGENTS.md`；自动改写 `~/.codex/tools`（含 Windows 反斜杠与软链真路径）并校验所有 MCP 引用 |
| 🧠 **记忆导出 + `dsh-mnemon` 导入** | 同时覆盖 `memories/`、`memories_v2/` 与 `memories*_1.sqlite` 只读探测；面板与 CLI 均可一键预览/导入 **dsh-mnemon**（Runtime 容量裁剪去重 + Documents 全文入库） |
| 💬 **会话导入（支持 `.jsonl.zst`）** | 递归统计 `.jsonl` 与 Codex `0.179+` 默认 `.jsonl.zst`（含 `archived_sessions`），支持增量只读暂存解压后委托 `dsh-chat-import`（`import_chat`）；内置 **标题回填**（兼容 `.jsonl.zst`）、**坏标题帧修复** 与 **非工作区原子归组**（兼容 DSH v4） |
| ⚙️ **模型 / Provider 配置建议** | 只读生成对齐 DSH 0.3 `llm-pi-ai.providers` 的 `settings-suggest.yml`（所有凭据自动脱敏并引导走环境变量 / `.credentials.yaml`），绝不直接覆写 `settings.yaml` |
| 🩺 **体检、可用性验证 & 斜杠命令** | `doctor` / `verify` 检查 Local Bundle 与 `cordis.patch.yml` 挂载状态、插件重复加载（`duplicate loader entry id`）、命令可执行性与 `AGENTS.md` 引用；内置聊天 `/codex2dsh` 快捷斜杠命令 |

---

## ⌨️ CLI 用法

终端交互默认输出彩色可读摘要；管道重定向或传入 `--json` 时输出纯净 JSON，支持 `--key value` 与 `--key=value` 两种传参方式：

```bash
codex2dsh ui [--port 3456]                         # 启动本地 DSH 风格可视化工作台
codex2dsh preview                                  # 只读扫描全部资产（含 .jsonl.zst）
codex2dsh mcp --apply [--mask-secrets]             # 生成 MCP 镜像 YAML
codex2dsh mcp-bundle --profile desktop --apply     # 安装为 DSH 0.3 独立 Local Bundle
codex2dsh skills --apply --target dsh              # 迁移技能到 ~/.dsh/skills（--target agents 为共享）
codex2dsh instructions --apply                     # 迁移并适配 $DSH_HOME/AGENTS.md
codex2dsh memory --apply                           # 导出 memories / memories_v2 / sqlite
codex2dsh memory-import [--preview]                # 导入记忆到 dsh-mnemon（~/.mnemon）
codex2dsh config --apply                           # 生成只读配置建议 settings-suggest.yml
codex2dsh sessions --preview                       # 统计会话规模与委托指引
codex2dsh titles                                   # 预览缺失标题的已导入会话
codex2dsh repair-titles --apply                    # 修复 0.1.1 遗留坏标题帧（需先关闭 DSH）
codex2dsh regroup --apply                          # 非工作区会话统一归组（执行后重启 DSH）
codex2dsh doctor                                   # 迁移健康体检
codex2dsh verify                                   # 迁移可调用性验证
codex2dsh ledger                                   # 查看迁移台账
```

---

## 🔒 安全边界

- **源目录只读**：`~/.codex/**` 下任何文件绝不写入、移动或删除。
- **凭据文件隔离**：`auth.json`、`chrome-native-hosts*.json` 仅报告存在，绝不读取内容；`.codex-global-state.json` 仅在「工作区归组」时只读解析非工作区列表与工作区根路径，不读取任何账号凭据。
- **密钥可控**：MCP 镜像默认原样迁移本地配置（开箱即用），`bearer_token_env_var` / `env_http_headers` / `env_vars` 优先渲染为 `!!js` 动态环境变量引用；勾选「密钥脱敏（`****`）」可一键脱敏。含本地密钥的产物切勿提交公开仓库。
- **零自动覆写**：写盘默认 dry-run 预览；安装 Local Bundle 前自动备份 `profiles/<profile>/package.json.codex2dsh.bak`；绝不直接覆盖 `~/.dsh/settings.yaml`。

详细承诺见 [docs/09-安全边界.md](docs/09-安全边界.md)。

---

## ❓ 常见问题

### MCP 迁移后如何让 DSH 真正生效且不被设置页覆盖？
在 DSH `0.3.x` 中，保存设置可能重写 `profiles/<profile>/cordis.patch.yml`。推荐使用面板「MCP 服务器 → **安装为 Local Bundle**」或运行 `codex2dsh mcp-bundle --profile desktop --apply`，把 MCP 放进独立的 `local-bundles/codex2dsh-mcp` 层，重启 DSH 即可长期稳定生效。

### Codex `0.179+` 的 `.jsonl.zst` 会话能迁移吗？
可以。`codex2dsh v1.0` 已完整识别 `.jsonl.zst` 并能直接从中提取标题首问；在「会话与配置」页勾选 **自动增量解压 `.jsonl.zst` 到只读暂存目录** 即可配合 `dsh-chat-import` 导入，不改动任何源会话文件。

### 卸载插件会删除已迁移的数据吗？
不会。执行 `dsh plugin --profile <name> remove codex2dsh` 仅卸载插件本身，所有已迁移的 MCP、技能、指令、记忆和会话都会完整保留。

---

## 📚 文档与致谢

- 架构与规范文档：[01-总体架构](docs/01-总体架构.md) · [02-Codex配置解剖](docs/02-Codex配置解剖.md) · [03-映射规范](docs/03-映射规范.md) · [06-测试与验收](docs/06-测试与验收.md) · [09-安全边界](docs/09-安全边界.md) · [10-致谢与引用](docs/10-致谢与引用.md)
- 变更日志：[CHANGELOG.md](CHANGELOG.md) · 贡献指南：[CONTRIBUTING.md](CONTRIBUTING.md)
- 致谢社区贡献者与协作者：[@Nwflower](https://github.com/Nwflower)（`dsh-chat-import`）、[@mbj733](https://github.com/mbj733)（PR #3）、[@j422917558](https://github.com/j422917558)（Issue #2）、[dsh-mnemon](https://github.com/omdsh-dev/dsh-mnemon) 与 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)。

MIT License · see [LICENSE](LICENSE).
