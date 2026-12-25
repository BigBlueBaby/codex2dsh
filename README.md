<div align="center">

<img src="assets/logo.svg?v=1.1.0" width="88" height="88" alt="Codex2DSH 图标" />

# Codex2DSH

### 把 Codex 的 MCP、技能、全局指令、记忆与会话历史，一键无痛迁入 DeepSeek Harness

**契合 DSH 0.3 原生明暗双主题界面，既可作为插件常驻「设置 → Codex 迁移」，也可通过 `npx codex2dsh ui` 零安装秒开本地工作台。**<br/>
源码全程只读、预览优先、实时进度、绝不吞掉报错、一键安装独立 Local Bundle 免疫设置页覆写——让积累多年的 Codex 配置在 DSH 里开箱即用。

<p>
  <a href="https://www.npmjs.com/package/codex2dsh"><img src="https://img.shields.io/npm/v/codex2dsh?style=flat&color=18181b" alt="npm 版本" /></a>
  <a href="https://www.npmjs.com/package/codex2dsh"><img src="https://img.shields.io/npm/dm/codex2dsh?style=flat&color=4176e6" alt="npm 月下载量" /></a>
  <a href="https://github.com/BigBlueBaby/codex2dsh/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/BigBlueBaby/codex2dsh/ci.yml?label=CI&style=flat" alt="CI 状态" /></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-2563eb?style=flat" alt="全平台支持" />
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.19-16a34a?style=flat" alt="Node >= 22.19" />
  <img src="https://img.shields.io/badge/DSH-0.1.x%20~%200.3.x-4176e6?style=flat" alt="DSH 版本兼容" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/MIT-64748b?style=flat" alt="MIT 开源协议" /></a>
</p>

<p>
  <strong>简体中文</strong> ·
  <a href="README.en.md">English</a> ·
  <a href="#30-秒便捷安装">便捷安装</a> ·
  <a href="#核心特色">核心特色</a> ·
  <a href="#装好后怎么用">3 步上手</a> ·
  <a href="#整体架构">整体架构</a> ·
  <a href="#命令行参考">CLI 参考</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="https://github.com/BigBlueBaby/codex2dsh/issues">反馈问题</a>
</p>

<br/>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/overview-dark.png?v=1.1.0" />
  <img src="assets/screenshots/overview-light.png?v=1.1.0" width="900" alt="Codex2DSH 主工作台：6 格资产概览、一键迁移真实进度条与持久诊断日志台（自动适配亮/暗双主题）" />
</picture>

</div>

---

## Codex2DSH 解决什么痛点？

从 **OpenAI Codex（CLI / Desktop）** 迁移到 **DeepSeek Harness（DSH）** 时，手工复制配置文件不仅繁琐，还会踩中一堆隐蔽暗坑：格式不兼容、保存设置丢 MCP、新版 `.jsonl.zst` 会话扫不到、中文标题变成工作区路径、失败时看不到任何报错……

Codex2DSH 帮你把整条迁移链路打磨成 **可预览、可验证、可回溯** 的标准体验：

| 常见迁移痛点 | Codex2DSH 怎么解决 |
| :--- | :--- |
| DSH 0.3 在设置页保存后，手写进 `cordis.patch.yml` 的 MCP 被清空 | **独立 Local Bundle 一键挂载**：写入 `profiles/<p>/local-bundles/codex2dsh-mcp` 并自动备份登记到 `package.json`，**彻底免疫设置页覆写** |
| Codex `config.toml` 里有 HTTP MCP、多行 `args`、`env_vars`、`enabled = false` | **零依赖完整 TOML 解析**：原生识别 stdio / `streamable-http` / `bearer_token_env_var` / `env_http_headers` / `env_vars`，动态 Token 自动转 `!!js` 表达式、不落明文 |
| Codex `0.179+` 把 97% 历史会话改成了 `.jsonl.zst`，普通工具扫不到 | **原生支持 `.jsonl.zst`**：递归识别压缩与明文会话，提供只读增量暂存解压对接 `dsh-chat-import`，并可直接从 `.jsonl.zst` 提取首问回填中文标题 |
| 技能缺 `frontmatter`、带 `scripts`/`references`/`assets` 或重复运行产生一堆副本 | **全资源二进制安全随迁 + 真幂等**：可选落盘至 `~/.dsh/skills`（DSH 0.3 最高优先级）或 `~/.agents/skills`，同名冲突自动消歧且二次运行零重复 |
| 批量迁移某一步失败，只看到一个红叉却完全不知道错在哪 | **逐步骤独立结果 + 持久诊断日志台**：绝不覆盖前序步骤报错，醒目红框展示根因与修复建议，支持按状态筛选和一键 **「复制诊断报告」** |
| 怕迁移把原 Codex 配置或 DSH 现有设置改坏 | **源码只读 + 默认预览 + 自动备份**：`~/.codex/**` 绝不改动，凭据文件（`auth.json` 等）只读隔离，绝不自动覆盖 `~/.dsh/settings.yaml` |

> **坦诚说边界**：`auth.json` 中的 OAuth 登录态、Codex 桌面私有状态、以及与 DSH 语义不同的 `hooks.json` / `rules/default.rules` **不会也不应强行搬运**；工具会清楚标注它们的状态和替代配置建议，不搞“表面成功、实则失效”的黑盒迁移。

---

## 30 秒便捷安装

环境要求：**Node.js ≥ 22.19** · **DeepSeek Harness `0.1.x` ~ `0.3.x`** · 本机已有 `~/.codex` 配置。

### 方式一：一句话发给 DSH 对话框自动安装（推荐）

直接把下面整段发给你的 DeepSeek Harness 对话框，它会自动检查环境、识别当前激活的 Profile、完成安装并执行只读资产预览：

```text
帮我安装并验证 codex2dsh 插件：
1. 检查本机 Node.js（>= 22.19）和 dsh CLI 是否可用；若不满足请直接告知原因并停止。
2. 识别当前正在使用的 DSH profile（如 desktop 或 web），执行 `dsh plugin --profile <profile> add codex2dsh` 安装最新版。
3. 执行 `npx codex2dsh preview` 对本机 ~/.codex 做一次只读扫描，向我汇报检测到的 MCP、技能、指令、记忆和会话规模。
4. 提醒我重启 DSH 后在「设置 → Codex 迁移」打开可视化面板（无需自动写入任何配置）。
```

### 方式二：终端一行命令自动识别 Profile 安装

```bash
npx codex2dsh install
# 自动探测 ~/.dsh/profiles/（优先 desktop → web）并调用 dsh plugin add codex2dsh
# 如需指定 profile：npx codex2dsh install --profile web
```

### 方式三：零安装即开即用本地可视化工作台

还没开 DSH、或者需要**在关闭 DSH 时执行坏帧修复 / 工作区归组**？一行命令直接打开同款 DSH 风格迁移工作台（会自动唤起浏览器）：

```bash
npx codex2dsh ui
# 默认打开 http://127.0.0.1:3456（支持 --port 3456 / --no-open / --codex-home / --dsh-home）
```

<details>
<summary><strong>方式四：手动命令安装 / 开发者本地联调</strong></summary>

```bash
# 手动安装到指定 DSH profile：
dsh plugin --profile desktop add codex2dsh

# 开发者本地源码链接：
git clone https://github.com/BigBlueBaby/codex2dsh.git
cd codex2dsh
dsh plugin --profile desktop add -w link:$(pwd)

# 卸载（仅移除插件本身，已迁移的 MCP / 技能 / 指令 / 记忆 / 会话全部保留）：
dsh plugin --profile desktop remove codex2dsh
```

</details>

---

## 核心特色

### 1. 原生契合 DSH 0.3 视觉体系 + 不丢报错的一键批量迁移

彻底推翻旧版简陋表单，全面采用 `@deepseek-ai/dsh-client-ui-theme` 的 `--dsw-alias-*` 设计令牌，自动跟随 DSH 亮/暗双主题切换。顶部 **6 格资产 KPI 卡片**一键直达对应模块，**一键迁移**提供真实百分比进度条与逐步骤独立结果卡片；底部 **执行输出与诊断日志** 完整保留本次会话所有运行记录，支持按「全部 / 仅失败 / 仅迁移 / 仅跳过」过滤。

> 首页实景见文首自适应亮/暗主图（支持在 GitHub 明暗模式下自动切换展示）。

---

### 2. MCP 全协议镜像（stdio + HTTP）+ DSH 0.3 独立 Local Bundle 防覆写

完整支持 Codex `config.toml` 的 `stdio` 与 `streamable-http` MCP 服务器（含多行 `args`、`enabled = false` 自动跳过、`bearer_token_env_var` / `env_http_headers` / `env_vars` 转 `!!js` 动态环境变量、本地工具目录随迁与路径重写）。右侧内置 **YAML 实时预览与一键复制**；点击 **「安装为 Local Bundle」** 可直接写入 `profiles/<profile>/local-bundles/codex2dsh-mcp` 并自动备份 `package.json.codex2dsh.bak`，彻底告别 DSH 设置页保存覆写 `cordis.patch.yml` 的烦恼。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/mcp-dark.png?v=1.1.0" />
    <img src="assets/screenshots/mcp-light.png?v=1.1.0" width="900" alt="MCP 服务器迁移面板：stdio/HTTP 协议识别、Local Bundle 安全挂载与实时 YAML 预览" />
  </picture>
</p>

---

### 3. 迁移可调用性验证（Verify）、健康体检（Doctor）与一键复制诊断报告

迁移成功不等于“文件写出来了”，而是 **“在 DSH 里真正能跑起来”**。内置的 **可调用性验证（Verify）** 会逐项核查：MCP 是否已在目标 Profile 生效（兼容 `local-bundles` 与 `cordis.patch.yml`）、是否存在插件重复加载（`duplicate loader entry id`）、每个 stdio 服务器的启动命令与配置文件是否真实存在、`AGENTS.md` 中的 MCP 引用是否有效。遇到任何报错，点一下 **「复制诊断报告」** 即可粘贴排查或提交 Issue。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/diagnostics-dark.png?v=1.1.0" />
    <img src="assets/screenshots/diagnostics-light.png?v=1.1.0" width="900" alt="体检、可调用性验证、迁移台账与持久执行输出诊断控制台" />
  </picture>
</p>

---

### 4. 全资产闭环：技能、指令、记忆（含 `dsh-mnemon`）与 `.jsonl.zst` 会话

- **技能（Skills）**：支持写入 `~/.dsh/skills`（DSH 0.3 最高优先级 rank 400）或 `~/.agents/skills`（多代理共享）；按前缀批量排除、自动补全缺失 `frontmatter`、二进制安全复制 `scripts/` / `references/` / `assets/`，同名冲突消歧后二次运行幂等跳过。
- **全局指令（`AGENTS.md`）**：合并 `AGENTS.md` 与 `instructions.md` → `$DSH_HOME/AGENTS.md`，自动改写 `~/.codex/tools`（含 Windows 反斜杠与 Junction 软链真路径）并校验 MCP 引用（自动排除普通英文停用词误报）。
- **记忆与 `dsh-mnemon`**：同时导出 `memories/`、`memories_v2/` 与 `memories*_1.sqlite`；面板与 CLI 均可直接预览并导入 **dsh-mnemon** 全局记忆引擎（Runtime 容量裁剪去重 + Documents 全文入库）。
- **会话与配置**：原生识别 Codex `0.179+` 的 `.jsonl.zst` 压缩会话并提供只读暂存解压委托 `dsh-chat-import`；内置 **标题回填**（支持 `.jsonl.zst` 首问提取）、**坏帧修复**、**非工作区原子归组**（兼容 DSH v4）与对齐 DSH 0.3 `llm-pi-ai.providers` 的只读配置建议。

---

## 装好后怎么用

1. **打开迁移工作台**  
   安装插件重启 DSH 后打开 **设置 → Codex 迁移**（DSH 0.3 一级导航，也兼容 **设置 → 插件 → codex2dsh**），或在终端直接运行 `npx codex2dsh ui`。
2. **先「预览全部」，再「一键执行所选」**  
   在顶部确认源目录与 6 格资产数，点击 **预览全部（零写入）** 查看完整清单；需要细化勾选时切到「MCP 服务器」或「技能」页过滤，然后回到「一键迁移」确认执行（推荐同时勾选 **同步安装为独立 Local Bundle**）。
3. **点击「验证可用性」并重启 DSH**  
   切到「体检与台账」点 **可调用性验证**，确认 MCP 挂载、启动命令和 `AGENTS.md` 引用全部变绿，重启 DSH 即可立刻用上全部迁移成果。

---

## 整体架构

底层严格按 **`解析与适配（lib/* 零外部依赖）` → `统一面板/工具/CLI 编排` → `DSH 0.3 隔离落盘`** 分层设计，源目录 `~/.codex` 全程只读：

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-zh-dark.svg?v=1.1.0" />
    <img src="assets/architecture-zh-light.svg?v=1.1.0" width="900" alt="Codex2DSH 整体架构图：Codex 源目录只读解析经零依赖核心引擎落盘至 DSH 0.3 Local Bundle、技能、指令、记忆与会话" />
  </picture>
</p>

---

## 命令行参考

终端交互默认输出彩色可读摘要；管道重定向或传入 `--json` 时输出纯净 JSON，同时支持 `--key value` 与 `--key=value`：

```bash
codex2dsh ui [--port 3456] [--no-open]             # 启动本地 DSH 风格可视化工作台
codex2dsh install [--profile desktop]              # 自动探测 DSH profile 并安装插件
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

> 在 DSH 聊天框内也支持直接输入 `/codex2dsh preview`、`/codex2dsh doctor`、`/codex2dsh verify`、`/codex2dsh help`。

---

## 常见问题

<details>
<summary><strong>MCP 迁移后为什么推荐用 Local Bundle，而不是直接粘进 cordis.patch.yml？</strong></summary>

DSH `0.3.x` 在设置页保存配置时可能会重写用户的 `profiles/<profile>/cordis.patch.yml`，导致手工粘贴进去的 MCP 条目丢失。通过面板 **「安装为 Local Bundle」** 或 CLI `codex2dsh mcp-bundle --profile desktop --apply` 写入 `local-bundles/codex2dsh-mcp` 并登记到 `package.json`（修改前自动留存 `package.json.codex2dsh.bak`），可彻底避免设置页覆写。

</details>

<details>
<summary><strong>Codex 0.179+ 的 .jsonl.zst 压缩会话怎么导入？</strong></summary>

`codex2dsh` 会自动递归统计 `.jsonl` 与 `.jsonl.zst`（含 `archived_sessions`），并在标题提取时无缝解压 `.jsonl.zst`。在面板「会话与配置」勾选 **「自动增量解压 `.jsonl.zst` 到只读暂存目录」**（或调用 `migrate_codex_sessions({ stageZst: true })`）后委托 `dsh-chat-import` 导入，全程绝不修改源会话文件。

</details>

<details>
<summary><strong>迁移密钥安全吗？会不会把我的 API Key 泄露出去？</strong></summary>

1. `auth.json`、`chrome-native-hosts*.json` 等登录凭据文件**绝不读取、绝不迁移**；
2. `bearer_token_env_var`、`env_http_headers`、`env_vars` 会自动转为 `!!js` 动态读取本机环境变量，**不落明文**；
3. MCP 里的本地参数密钥默认原样迁移以保证开箱即用（产物仅保存在你本机 `~/.dsh/codex2dsh/`）；如果你希望完全不写本地密码，勾选 **「敏感密钥脱敏（`****`）」** 即可一键替换为占位符。详情见 [docs/09-安全边界.md](docs/09-安全边界.md)。

</details>

<details>
<summary><strong>维护者如何一键全自动发版（GitHub + npm OIDC）？</strong></summary>

仓库已接入 **npm Trusted Publisher（GitHub Actions OIDC，免长期 `NPM_TOKEN`）** 与一键发版脚本 `scripts/release.mjs`：

```bash
# 1. 在 CHANGELOG.md 写好新版本节（如 ## [1.2.0]）
# 2. 按需刷新脱敏演示截图：npm run screenshots
# 3. 一行命令自动完成版本同步 + 全量门禁 + 提交打标 + 推送触发 OIDC 自动发布 npm & GitHub Release：
npm run release -- 1.2.0 --push
```

</details>

---

## 文档与开源致谢

- 深入文档：[01-总体架构](docs/01-总体架构.md) · [02-Codex配置解剖](docs/02-Codex配置解剖.md) · [03-映射规范](docs/03-映射规范.md) · [06-测试与验收](docs/06-测试与验收.md) · [09-安全边界](docs/09-安全边界.md) · [10-致谢与引用](docs/10-致谢与引用.md) · [贡献指南](CONTRIBUTING.md)
- 致谢开源协作项目与社区贡献者：[@Nwflower](https://github.com/Nwflower)（[dsh-chat-import](https://github.com/Nwflower/dsh-chat-import)）、[@mbj733](https://github.com/mbj733)（PR #3）、[@j422917558](https://github.com/j422917558)（Issue #2）、[dsh-mnemon](https://github.com/omdsh-dev/dsh-mnemon) 与 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)。

MIT License · see [LICENSE](LICENSE).
