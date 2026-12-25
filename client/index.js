/* global window, document, fetch, navigator */
// client/index.js —— codex2dsh v1.0.0 Browser 侧原生 DSH 风格迁移面板（零构建 CJS factory）
//
// 全面重构特性：
//   1. 原生契合 DeepSeek Harness 视觉体系（全面采用 --dsw-alias-* 设计令牌，自动适配明/暗双主题）；
//   2. 跨代槽位兼容：DSH 0.3+ 注册 settings.section（含图标）+ plugins.bundle.config，
//      旧版宿主兼容 settings.plugins.tab；同份代码亦驱动 `codex2dsh ui` 本地独立工作台；
//   3. 一键批量迁移提供真实百分比进度条、逐步骤独立结果，绝不覆盖或吞掉前序步骤报错；
//   4. 持久执行输出与诊断控制台：完整展示错误原因、警告、条目明细、YAML/文本预览与一键复制诊断报告；
//   5. 完整中英双语（zh / en），零缺 key，无阻塞式 window.confirm 弹窗。

window.__ModuleLoader__.load({
  id: "codex2dsh",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");
    const { useState, useEffect, useCallback, useMemo } = React;
    const h = React.createElement;

    const NS = "codex2dsh";
    const STYLE_ID = "codex2dsh-dsh-ui-styles";

    const DICT = {
      zh: {
        "settings.tab": "Codex 迁移",
        "header.title": "Codex → DSH 迁移工作台",
        "header.subtitle": "把 Codex 的 MCP、技能、全局指令、记忆、会话与配置安全迁移到 DeepSeek Harness",
        "header.codexHome": "Codex 源目录",
        "header.dshHome": "DSH 目标根",
        "header.applyPath": "切换路径",
        "header.refresh": "刷新状态",
        "header.doctor": "体检",
        "header.verify": "验证可用性",
        "header.junction": "软链真实路径",
        "header.profileActive": "已挂载 MCP",
        "header.profilePending": "未挂载 MCP",
        "header.secretsBanner": "凭据文件已只读隔离（绝不读取或迁移内容）",
        "kpi.mcp": "MCP 服务器",
        "kpi.skills": "用户技能",
        "kpi.instructions": "全局指令",
        "kpi.memory": "记忆资产",
        "kpi.sessions": "历史会话",
        "kpi.secrets": "凭据隔离",
        "tab.quick": "一键迁移",
        "tab.mcp": "MCP 服务器",
        "tab.skills": "技能",
        "tab.docs": "指令与记忆",
        "tab.sessions": "会话与配置",
        "tab.diag": "体检与台账",
        "opt.title": "全局迁移选项",
        "opt.maskSecrets": "敏感密钥脱敏（****）",
        "opt.maskSecrets.desc": "关闭 = 原样迁移本地密钥（默认）；开启 = 替换为 **** 占位符",
        "opt.migrateTools": "随迁本地工具目录（~/.codex/tools）",
        "opt.migrateTools.desc": "复制 MCP 引用的本地工具目录并自动重写镜像内路径",
        "opt.force": "覆盖已有冲突文件（force）",
        "opt.force.desc": "目标文件已存在且内容不同时允许覆盖更新（默认跳过并提示冲突）",
        "opt.fixFrontmatter": "自动补全缺失的 Skill frontmatter",
        "opt.fixFrontmatter.desc": "为无 YAML 头部的 SKILL.md 自动生成 name / description",
        "opt.skillsTarget": "技能落盘目录",
        "opt.skillsTarget.dsh": "~/.dsh/skills（DSH 专属 · 高优先级推荐）",
        "opt.skillsTarget.agents": "~/.agents/skills（多代理共享）",
        "opt.installBundle": "MCP 同步安装为独立 Local Bundle（防设置页覆写）",
        "opt.profile": "目标 Profile",
        "quick.title": "选择要执行的迁移模块",
        "quick.hint": "推荐先点「预览全部」确认零副作用清单，再一键执行；每步独立记录输出与报错，互不覆盖。",
        "quick.previewAll": "预览全部（零写入）",
        "quick.runSelected": "一键执行所选",
        "quick.confirmTitle": "即将按顺序执行以下 {n} 项迁移（只写目标产物，绝不修改 Codex 源文件）：",
        "quick.confirmGo": "确认开始执行",
        "quick.cancel": "取消",
        "quick.running": "正在执行（{cur}/{total}）：{label}…",
        "quick.finished": "批量任务已结束：{ok} 成功 · {fail} 失败 · {warn} 条警告",
        "quick.viewDetail": "查看输出",
        "cat.mcp": "MCP 服务器",
        "cat.skills": "技能",
        "cat.instructions": "全局指令",
        "cat.memory": "记忆导出",
        "cat.memory-import": "导入 dsh-mnemon",
        "cat.config": "配置建议",
        "cat.sessions": "会话导入",
        "cat.doctor": "迁移体检",
        "cat.verify": "可调用性验证",
        "cat.ledger": "迁移台账",
        "cat.install-mcp-bundle": "安装 MCP Local Bundle",
        "cat.backfill-titles": "修复会话标题",
        "cat.repair-titles": "坏标题帧检测/修复",
        "cat.regroup": "非工作区归组",
        "mcp.search": "搜索 MCP 服务器名或命令/URL…",
        "mcp.onlyEnabled": "仅选启用项",
        "mcp.bundleTitle": "DSH 0.3 安全挂载（独立 Local Bundle）",
        "mcp.bundleDesc": "把已选 MCP 写入 profiles/<profile>/local-bundles/codex2dsh-mcp 并登记到 package.json（自动备份），避免设置页保存时覆写 cordis.patch.yml。",
        "mcp.bundlePreview": "预览挂载",
        "mcp.bundleInstall": "安装为 Local Bundle",
        "mcp.yamlPreview": "生成的 MCP 配置 YAML 预览",
        "skills.search": "搜索技能名称…",
        "skills.excludePlaceholder": "排除前缀，逗号分隔（如 ccpanes-, hatch-）",
        "skills.applyExclude": "按前缀排除",
        "docs.instrTitle": "全局指令（AGENTS.md / instructions.md → $DSH_HOME/AGENTS.md）",
        "docs.instrDesc": "完整保留正文并合并，自动改写 ~/.codex/tools 路径并校验 MCP 引用。",
        "docs.memTitle": "Codex 记忆导出（memories / memories_v2 / SQLite → $DSH_HOME/memories/codex）",
        "docs.memDesc": "安全导出 Markdown/JSON 记忆文件，只读探测 SQLite 文本条目。",
        "docs.mnemonTitle": "导入 dsh-mnemon 全局记忆引擎（~/.mnemon）",
        "docs.mnemonDesc": "提炼 memory_summary.md 写入 Runtime 投影（自动按容量裁剪去重），并把完整文档导入 Documents 可搜索库。",
        "sessions.title": "Codex 历史会话导入（委托 dsh-chat-import）",
        "sessions.stageZst": "自动增量解压 .jsonl.zst 到只读暂存目录（兼容 Codex 0.179+ 压缩会话）",
        "sessions.fixTitles": "修复标题",
        "sessions.regroup": "工作区归组",
        "sessions.repairCheck": "坏帧检测",
        "sessions.configTitle": "模型 / Provider / 权限配置建议（只读片段 settings-suggest.yml）",
        "sessions.configDesc": "生成对齐 DSH 0.3 llm-pi-ai.providers 的建议 YAML（所有凭据自动脱敏），绝不直接覆盖 settings.yaml。",
        "diag.title": "健康体检、可调用性验证与台账",
        "diag.ledgerEmpty": "暂无台账记录",
        "action.all": "全选",
        "action.none": "清空",
        "action.selected": "已选 {n} / {total}",
        "action.preview": "预览",
        "action.apply": "执行",
        "action.busy": "执行中…",
        "action.copy": "复制",
        "action.copied": "已复制",
        "console.title": "执行输出与诊断日志",
        "console.empty": "尚未执行操作。点击任意「预览」或「执行」按钮后，这里会完整记录每次运行的输出、警告与报错详情。",
        "console.copyDiag": "复制诊断报告",
        "console.clear": "清空记录",
        "console.filterAll": "全部",
        "console.filterError": "仅失败/无效",
        "console.filterChanged": "仅迁移/生成",
        "console.filterSkipped": "仅跳过",
        "console.errorTitle": "执行失败 / 错误详情",
        "console.warningsTitle": "提示与警告",
        "console.nextStepsTitle": "建议下一步",
        "badge.migrated": "已迁移",
        "badge.generated": "已生成",
        "badge.delegated": "已委托",
        "badge.skipped": "跳过",
        "badge.invalid": "失败/无效",
        "badge.previewed": "预览",
        "badge.ok": "成功",
        "badge.fail": "失败",
        "kind.mcp": "MCP",
        "kind.skill": "技能",
        "kind.tool": "工具",
        "kind.instruction": "指令",
        "kind.memory": "记忆",
        "kind.session": "会话",
        "kind.config": "配置",
        "kind.secret": "凭据",
        "kind.other": "其他",
        "kpi.sub.mcp": "已禁用 {disabled} · 工具 {tools}",
        "kpi.sub.tools": "本地工具 {tools}",
        "kpi.sub.selected": "已选 {n}",
        "kpi.sub.none": "未发现",
        "kpi.sub.mem": "SQLite {sql} · mnemon {state}",
        "kpi.sub.ledger": "台账 {n} 条",
        "state.ready": "就绪",
        "state.notInstalled": "未装",
        "state.disabled": "已禁用",
        "state.migratable": "可迁移",
        "state.optional": "可选",
        "state.readonly": "只读建议",
        "console.records": "{n} 条记录",
        "loadError": "请求失败：{msg}",
      },
      en: {
        "settings.tab": "Codex Migration",
        "header.title": "Codex → DSH Migration Workspace",
        "header.subtitle": "Safely migrate Codex MCP servers, skills, instructions, memory, sessions & config into DeepSeek Harness",
        "header.codexHome": "Codex Source",
        "header.dshHome": "DSH Target",
        "header.applyPath": "Apply Path",
        "header.refresh": "Refresh",
        "header.doctor": "Doctor",
        "header.verify": "Verify",
        "header.junction": "Resolved Path",
        "header.profileActive": "MCP Active",
        "header.profilePending": "MCP Pending",
        "header.secretsBanner": "Credential files isolated (never read or migrated)",
        "kpi.mcp": "MCP Servers",
        "kpi.skills": "Skills",
        "kpi.instructions": "Instructions",
        "kpi.memory": "Memory",
        "kpi.sessions": "Sessions",
        "kpi.secrets": "Secrets Shield",
        "tab.quick": "Quick Migrate",
        "tab.mcp": "MCP Servers",
        "tab.skills": "Skills",
        "tab.docs": "Instructions & Memory",
        "tab.sessions": "Sessions & Config",
        "tab.diag": "Diagnostics & Ledger",
        "opt.title": "Global Options",
        "opt.maskSecrets": "Mask secrets (****)",
        "opt.maskSecrets.desc": "Off = keep local secrets as-is (default); On = replace with ****",
        "opt.migrateTools": "Migrate local tools (~/.codex/tools)",
        "opt.migrateTools.desc": "Copy referenced local tool directories and rewrite mirror paths",
        "opt.force": "Overwrite conflicting targets (force)",
        "opt.force.desc": "Allow updating existing files with differing content",
        "opt.fixFrontmatter": "Auto-generate missing Skill frontmatter",
        "opt.fixFrontmatter.desc": "Create name/description frontmatter when SKILL.md omits it",
        "opt.skillsTarget": "Skills Target Directory",
        "opt.skillsTarget.dsh": "~/.dsh/skills (DSH dedicated · highest priority)",
        "opt.skillsTarget.agents": "~/.agents/skills (cross-agent shared)",
        "opt.installBundle": "Also install MCP as isolated Local Bundle",
        "opt.profile": "Target Profile",
        "quick.title": "Select Modules to Migrate",
        "quick.hint": "Preview first (zero writes), then run selected modules. Every step preserves its own output, warnings and errors.",
        "quick.previewAll": "Preview All (Dry-Run)",
        "quick.runSelected": "Run Selected",
        "quick.confirmTitle": "Ready to execute {n} selected step(s) (source Codex files are never modified):",
        "quick.confirmGo": "Confirm & Run",
        "quick.cancel": "Cancel",
        "quick.running": "Running ({cur}/{total}): {label}…",
        "quick.finished": "Batch finished: {ok} succeeded · {fail} failed · {warn} warnings",
        "quick.viewDetail": "Inspect",
        "cat.mcp": "MCP Servers",
        "cat.skills": "Skills",
        "cat.instructions": "Instructions",
        "cat.memory": "Memory Export",
        "cat.memory-import": "Import to dsh-mnemon",
        "cat.config": "Config Suggestions",
        "cat.sessions": "Sessions",
        "cat.doctor": "Doctor",
        "cat.verify": "Verify Usability",
        "cat.ledger": "Ledger",
        "cat.install-mcp-bundle": "Install MCP Local Bundle",
        "cat.backfill-titles": "Fix Session Titles",
        "cat.repair-titles": "Check/Repair Bad Frames",
        "cat.regroup": "Regroup Workspaces",
        "mcp.search": "Filter MCP servers by name, command or URL…",
        "mcp.onlyEnabled": "Enabled Only",
        "mcp.bundleTitle": "DSH 0.3 Isolated Local Bundle",
        "mcp.bundleDesc": "Write MCP config to profiles/<profile>/local-bundles/codex2dsh-mcp and register in package.json (with backup) so Settings saves never overwrite it.",
        "mcp.bundlePreview": "Preview Bundle",
        "mcp.bundleInstall": "Install Local Bundle",
        "mcp.yamlPreview": "Generated MCP YAML Preview",
        "skills.search": "Filter skills…",
        "skills.excludePlaceholder": "Exclude prefixes, comma-separated (e.g. ccpanes-, hatch-)",
        "skills.applyExclude": "Exclude Prefix",
        "docs.instrTitle": "Global Instructions (AGENTS.md / instructions.md → $DSH_HOME/AGENTS.md)",
        "docs.instrDesc": "Merges instructions verbatim, rewrites ~/.codex/tools paths and validates MCP references.",
        "docs.memTitle": "Memory Export (memories / memories_v2 / SQLite → $DSH_HOME/memories/codex)",
        "docs.memDesc": "Exports Markdown/JSON memory assets and probes SQLite read-only.",
        "docs.mnemonTitle": "Import into dsh-mnemon (~/.mnemon)",
        "docs.mnemonDesc": "Distills memory_summary.md into Runtime budget and imports full docs into Documents.",
        "sessions.title": "Codex Session History (via dsh-chat-import)",
        "sessions.stageZst": "Auto-stage .jsonl.zst to read-only .jsonl cache (Codex 0.179+)",
        "sessions.fixTitles": "Fix Titles",
        "sessions.regroup": "Regroup",
        "sessions.repairCheck": "Check Bad Frames",
        "sessions.configTitle": "Model / Provider / Permission Suggestions (settings-suggest.yml)",
        "sessions.configDesc": "Generates DSH 0.3 llm-pi-ai aligned suggestions with secrets masked; never modifies settings.yaml directly.",
        "diag.title": "Health Check, Usability Verification & Ledger",
        "diag.ledgerEmpty": "No ledger entries yet",
        "action.all": "All",
        "action.none": "None",
        "action.selected": "{n} / {total} selected",
        "action.preview": "Preview",
        "action.apply": "Apply",
        "action.busy": "Working…",
        "action.copy": "Copy",
        "action.copied": "Copied",
        "console.title": "Execution Output & Diagnostics",
        "console.empty": "No operations run yet. Output, warnings, errors and copyable diagnostic reports appear here.",
        "console.copyDiag": "Copy Diagnostic Report",
        "console.clear": "Clear",
        "console.filterAll": "All",
        "console.filterError": "Failed/Invalid",
        "console.filterChanged": "Migrated",
        "console.filterSkipped": "Skipped",
        "console.errorTitle": "Error Details",
        "console.warningsTitle": "Warnings",
        "console.nextStepsTitle": "Recommended Next Steps",
        "badge.migrated": "migrated",
        "badge.generated": "generated",
        "badge.delegated": "delegated",
        "badge.skipped": "skipped",
        "badge.invalid": "invalid",
        "badge.previewed": "preview",
        "badge.ok": "OK",
        "badge.fail": "Failed",
        "kind.mcp": "MCP",
        "kind.skill": "Skill",
        "kind.tool": "Tool",
        "kind.instruction": "Instruction",
        "kind.memory": "Memory",
        "kind.session": "Session",
        "kind.config": "Config",
        "kind.secret": "Secret",
        "kind.other": "Other",
        "kpi.sub.mcp": "disabled {disabled} · tools {tools}",
        "kpi.sub.tools": "local tools {tools}",
        "kpi.sub.selected": "{n} selected",
        "kpi.sub.none": "None",
        "kpi.sub.mem": "SQLite {sql} · mnemon {state}",
        "kpi.sub.ledger": "{n} ledger entries",
        "state.ready": "ready",
        "state.notInstalled": "missing",
        "state.disabled": "disabled",
        "state.migratable": "ready",
        "state.optional": "optional",
        "state.readonly": "read-only",
        "console.records": "{n} logs",
        "loadError": "Request failed: {msg}",
      },
    };

    const BATCH_MODULES = [
      { id: "mcp", defaultChecked: true },
      { id: "skills", defaultChecked: true },
      { id: "instructions", defaultChecked: true },
      { id: "memory", defaultChecked: true },
      { id: "memory-import", defaultChecked: false },
      { id: "config", defaultChecked: true },
    ];

    const KIND_LABEL = {
      mcp: "kind.mcp", skill: "kind.skill", tool: "kind.tool", instruction: "kind.instruction",
      memory: "kind.memory", session: "kind.session", config: "kind.config",
      secret: "kind.secret", other: "kind.other",
    };

    const CSS = `
.c2d-root {
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif);
  color: var(--dsw-alias-label-primary, #0f1115);
  font-size: 13px;
  line-height: 1.5;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.c2d-card {
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,0.08));
  border-radius: var(--dsw-radius-lg, 12px);
  padding: 14px 16px;
  box-shadow: var(--dsw-shadow-lv1, 0 1px 2px rgba(0,0,0,0.04));
}
.c2d-header {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.c2d-header-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.c2d-title-wrap { display: flex; flex-direction: column; gap: 2px; }
.c2d-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.c2d-title { font-size: 16px; font-weight: 600; letter-spacing: -0.01em; margin: 0; }
.c2d-subtitle { font-size: 12px; color: var(--dsw-alias-label-secondary, #61666b); }
.c2d-ver {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2, #f1f3f5);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,0.1));
  color: var(--dsw-alias-label-secondary, #61666b);
}
.c2d-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.c2d-meta-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,0.06));
}
.c2d-input {
  background: var(--dsw-alias-bg-layer-2, #f1f3f5);
  color: var(--dsw-alias-label-primary, #0f1115);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,0.12));
  border-radius: var(--dsw-radius-md, 8px);
  padding: 5px 10px;
  font-size: 12px;
  font-family: inherit;
  outline: none;
  transition: border-color .15s, background .15s;
}
.c2d-input:focus {
  border-color: var(--dsw-alias-state-business-primary, #4176e6);
  background: var(--dsw-alias-bg-layer-1, #ffffff);
}
.c2d-select {
  background: var(--dsw-alias-bg-layer-2, #f1f3f5);
  color: var(--dsw-alias-label-primary, #0f1115);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,0.12));
  border-radius: var(--dsw-radius-md, 8px);
  padding: 5px 8px;
  font-size: 12px;
  font-family: inherit;
}
.c2d-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: var(--dsw-radius-md, 8px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,0.12));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  color: var(--dsw-alias-label-primary, #0f1115);
  font-size: 12px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  transition: background .15s, border-color .15s, opacity .15s;
}
.c2d-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,0.04));
  border-color: var(--dsw-alias-border-l3, rgba(0,0,0,0.18));
}
.c2d-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.c2d-btn-primary {
  background: var(--dsw-alias-button-primary-fill, #0f1115);
  color: var(--dsw-alias-label-primary-foreground, #ffffff);
  border-color: transparent;
}
.c2d-btn-primary:hover:not(:disabled) { opacity: 0.88; background: var(--dsw-alias-button-primary-fill, #0f1115); }
.c2d-btn-accent {
  background: var(--dsw-alias-state-business-primary, #4176e6);
  color: #ffffff;
  border-color: transparent;
}
.c2d-btn-accent:hover:not(:disabled) { opacity: 0.9; background: var(--dsw-alias-state-business-primary, #4176e6); }
.c2d-btn-sm { padding: 3px 9px; font-size: 11px; border-radius: var(--dsw-radius-sm, 6px); }
.c2d-kpi-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 780px) {
  .c2d-kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 480px) {
  .c2d-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.c2d-kpi {
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,0.07));
  border-radius: var(--dsw-radius-lg, 12px);
  padding: 11px 13px;
  cursor: pointer;
  text-align: left;
  font-family: inherit;
  color: inherit;
  transition: border-color .15s, background .15s, transform .1s;
}
.c2d-kpi:hover {
  border-color: var(--dsw-alias-border-l3, rgba(0,0,0,0.18));
  background: var(--dsw-alias-bg-layer-2, #f1f3f5);
}
.c2d-kpi-label { font-size: 11px; color: var(--dsw-alias-label-secondary, #61666b); margin-bottom: 3px; }
.c2d-kpi-val { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
.c2d-kpi-sub { font-size: 11px; color: var(--dsw-alias-label-tertiary, #979da6); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.c2d-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  background: var(--dsw-alias-bg-layer-2, #f1f3f5);
  border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,0.06));
  border-radius: var(--dsw-radius-lg, 12px);
  overflow-x: auto;
}
.c2d-tab {
  padding: 6px 12px;
  border-radius: var(--dsw-radius-md, 8px);
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font-size: 12px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: background .15s, color .15s;
}
.c2d-tab:hover { color: var(--dsw-alias-label-primary, #0f1115); }
.c2d-tab.active {
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  color: var(--dsw-alias-label-primary, #0f1115);
  font-weight: 600;
  box-shadow: var(--dsw-shadow-lv1, 0 1px 2px rgba(0,0,0,0.06));
}
.c2d-section-title { font-size: 14px; font-weight: 600; margin: 0 0 4px 0; }
.c2d-muted { font-size: 12px; color: var(--dsw-alias-label-secondary, #61666b); }
.c2d-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', sans-serif; font-size: 12px; }
.c2d-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.6;
  white-space: nowrap;
}
.c2d-pill-ok { background: rgba(21, 128, 61, 0.12); color: var(--dsw-alias-state-success-primary, #15803d); }
.c2d-pill-info { background: rgba(65, 118, 230, 0.13); color: var(--dsw-alias-state-business-primary, #4176e6); }
.c2d-pill-warn { background: rgba(180, 83, 9, 0.13); color: var(--dsw-alias-state-warn-primary, #b45309); }
.c2d-pill-err { background: rgba(220, 38, 38, 0.13); color: var(--dsw-alias-state-error-primary, #dc2626); }
.c2d-pill-neutral { background: var(--dsw-alias-bg-layer-2, #f1f3f5); color: var(--dsw-alias-label-secondary, #61666b); border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,0.06)); }
.c2d-banner {
  border-radius: var(--dsw-radius-md, 8px);
  padding: 10px 12px;
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.c2d-banner-err {
  background: rgba(220, 38, 38, 0.08);
  border: 1px solid rgba(220, 38, 38, 0.28);
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.c2d-banner-warn {
  background: rgba(180, 83, 9, 0.08);
  border: 1px solid rgba(180, 83, 9, 0.26);
  color: var(--dsw-alias-state-warn-primary, #b45309);
}
.c2d-banner-info {
  background: rgba(65, 118, 230, 0.08);
  border: 1px solid rgba(65, 118, 230, 0.24);
  color: var(--dsw-alias-state-business-primary, #4176e6);
}
.c2d-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.c2d-between { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.c2d-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,0.07));
  border-radius: var(--dsw-radius-md, 8px);
  overflow: hidden;
  max-height: 320px;
  overflow-y: auto;
}
.c2d-list-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 11px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,0.06));
  transition: background .12s;
}
.c2d-list-item:last-child { border-bottom: none; }
.c2d-list-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,0.03)); }
.c2d-check-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  cursor: pointer;
  padding: 4px 0;
}
.c2d-check-row input[type="checkbox"] { margin-top: 3px; accent-color: var(--dsw-alias-state-business-primary, #4176e6); }
.c2d-progress-track {
  width: 100%;
  height: 7px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-3, #e9ecf2);
  overflow: hidden;
}
.c2d-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--dsw-alias-state-business-primary, #4176e6);
  transition: width .25s ease;
}
.c2d-code {
  background: var(--dsw-alias-bg-layer-2, #f1f3f5);
  border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,0.08));
  border-radius: var(--dsw-radius-md, 8px);
  padding: 10px 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, sans-serif;
  font-size: 11.5px;
  line-height: 1.55;
  overflow: auto;
  max-height: 280px;
  white-space: pre;
  margin: 8px 0 0 0;
}
.c2d-opt-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 8px 16px;
}
.c2d-mod-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 8px;
}
.c2d-mod-tile {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 11px;
  border-radius: var(--dsw-radius-md, 8px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,0.1));
  background: var(--dsw-alias-bg-layer-2, #f1f3f5);
  cursor: pointer;
}
.c2d-mod-tile > span:first-child {
  flex-wrap: nowrap;
  min-width: 0;
}
.c2d-mod-tile > span:first-child span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.c2d-mod-tile.checked {
  border-color: var(--dsw-alias-state-business-primary, #4176e6);
  background: rgba(65, 118, 230, 0.06);
}
.c2d-console-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
`;

    function ensureStyles() {
      if (typeof document === "undefined" || !document.head || typeof document.createElement !== "function") return;
      if (document.getElementById(STYLE_ID)) return;
      const el = document.createElement("style");
      el.id = STYLE_ID;
      el.textContent = CSS;
      document.head.appendChild(el);
    }

    function fmt(text, vars) {
      return String(text).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] !== undefined ? vars[k] : `{${k}}`));
    }

    function toList(setOrArray) {
      return Array.isArray(setOrArray) ? setOrArray : Array.from(setOrArray || []);
    }

    function pillClass(status) {
      if (status === "migrated" || status === "generated" || status === "delegated" || status === "ok") return "c2d-pill c2d-pill-ok";
      if (status === "previewed" || status === "info") return "c2d-pill c2d-pill-info";
      if (status === "invalid" || status === "fail" || status === "error") return "c2d-pill c2d-pill-err";
      if (status === "warn") return "c2d-pill c2d-pill-warn";
      return "c2d-pill c2d-pill-neutral";
    }

    /** 统一 HTTP 请求封装：严格校验 res.ok 与 JSON 形态，绝不吞错误 */
    async function api(path, body) {
      const res = await fetch(path, body !== undefined
        ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
        : undefined);
      let data = null;
      let rawText = "";
      try {
        rawText = typeof res.text === "function" ? await res.text() : "";
        data = rawText ? JSON.parse(rawText) : (typeof res.json === "function" ? await res.json() : {});
      } catch (parseErr) {
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${rawText.slice(0, 200) || res.statusText || "请求失败"}`);
        throw new Error(`响应非合法 JSON：${parseErr.message}`);
      }
      if (res.ok === false) {
        const msg = (data && (data.error || (data.warnings && data.warnings[0]))) || `HTTP ${res.status}`;
        const err = new Error(msg);
        err.response = data;
        throw err;
      }
      return data;
    }

    async function copyText(text) {
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (_) {}
      try {
        if (typeof document !== "undefined" && document.createElement) {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          document.body.removeChild(ta);
          return true;
        }
      } catch (_) {}
      return false;
    }

    /** DSH 侧边栏设置图标（16x16 线性迁移箭头） */
    function NavIcon({ size }) {
      const s = size || 16;
      return h("svg", {
        width: s, height: s, viewBox: "0 0 24 24", fill: "none",
        stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round",
      }, [
        h("path", { key: "p1", d: "M7 7h10l-3-3" }),
        h("path", { key: "p2", d: "M17 17H7l3 3" }),
        h("path", { key: "p3", d: "M17 7v4" }),
        h("path", { key: "p4", d: "M7 17v-4" }),
      ]);
    }

    // ── 主迁移工作台组件 ──────────────────────────────────────────────────
    function MigrateTab({ t }) {
      useEffect(() => { ensureStyles(); }, []);

      const initOverride = (typeof window !== "undefined" && window.__CODEX2DSH_INIT__) || {};
      const [codexHomeInput, setCodexHomeInput] = useState(initOverride.codexHome || "");
      const [activeCodexHome, setActiveCodexHome] = useState(initOverride.codexHome || "");
      const [status, setStatus] = useState(null);
      const [loadErr, setLoadErr] = useState(null);
      const [loading, setLoading] = useState(false);

      const [activeTab, setActiveTab] = useState("quick");
      const [busyAction, setBusyAction] = useState(null);

      // 全局选项
      const [maskSecrets, setMaskSecrets] = useState(false);
      const [migrateTools, setMigrateTools] = useState(true);
      const [forceOverwrite, setForceOverwrite] = useState(false);
      const [fixFrontmatter, setFixFrontmatter] = useState(true);
      const [skillsTarget, setSkillsTarget] = useState("dsh");
      const [stageZst, setStageZst] = useState(true);
      const [installBundleOnQuick, setInstallBundleOnQuick] = useState(false);
      const [selectedProfile, setSelectedProfile] = useState("desktop");
      const [bundleName, setBundleName] = useState("codex2dsh-mcp");

      // 选择状态
      const [selMCP, setSelMCP] = useState(null);
      const [selSkills, setSelSkills] = useState(null);
      const [mcpSearch, setMcpSearch] = useState("");
      const [skillSearch, setSkillSearch] = useState("");
      const [excludePrefixText, setExcludePrefixText] = useState("");
      const [batchChosen, setBatchChosen] = useState(() => BATCH_MODULES.filter((m) => m.defaultChecked).map((m) => m.id));
      const [confirmBatch, setConfirmBatch] = useState(false);
      const [batchState, setBatchState] = useState(null); // { running, current, total, currentLabel, steps: [] }

      // 预览内容 & 执行日志控制台
      const [mcpYaml, setMcpYaml] = useState("");
      const [configYaml, setConfigYaml] = useState("");
      const [instrPreview, setInstrPreview] = useState("");
      const [logs, setLogs] = useState([]);
      const [activeLogId, setActiveLogId] = useState(null);
      const [consoleFilter, setConsoleFilter] = useState("all");
      const [copiedKey, setCopiedKey] = useState("");
      const [ledgerEntries, setLedgerEntries] = useState(null);

      const pushLog = useCallback((entry) => {
        const id = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
        const full = { id, ts: new Date().toLocaleTimeString(), ...entry };
        setLogs((prev) => [full, ...prev].slice(0, 30));
        setActiveLogId(id);
        return full;
      }, []);

      const load = useCallback(async (overridePath) => {
        setLoading(true);
        setLoadErr(null);
        try {
          const targetPath = overridePath !== undefined ? overridePath : activeCodexHome;
          const qs = targetPath ? `?codexHome=${encodeURIComponent(targetPath)}` : "";
          const s = await api(`/codex2dsh/status${qs}`);
          setStatus(s);
          if (!codexHomeInput && s.codexHome) setCodexHomeInput(s.codexHome);
          if (s.profiles && s.profiles.length > 0 && !s.profiles.some((p) => p.name === selectedProfile)) {
            setSelectedProfile(s.profiles[0].name);
          }
          setSelMCP((prev) => {
            if (prev !== null) return prev;
            const enabledList = (s.selectable && s.selectable.mcpDetails)
              ? s.selectable.mcpDetails.filter((m) => m.enabled).map((m) => m.name)
              : ((s.selectable && s.selectable.mcp) || []);
            return new Set(enabledList);
          });
          setSelSkills((prev) => {
            if (prev !== null) return prev;
            const list = (s.selectable && s.selectable.skillsDetails)
              ? s.selectable.skillsDetails.filter((sk) => sk.status === "ok" || sk.hasFrontmatter === false).map((sk) => sk.name)
              : ((s.selectable && s.selectable.skills) || []);
            return new Set(list);
          });
        } catch (err) {
          const msg = String((err && err.message) || err);
          setLoadErr(fmt(t("loadError"), { msg }));
          pushLog({ action: "status", label: t("header.refresh"), ok: false, error: msg, warnings: [msg], items: [] });
        } finally {
          setLoading(false);
        }
      }, [activeCodexHome, codexHomeInput, selectedProfile, t, pushLog]);

      useEffect(() => { load(); }, [activeCodexHome]);

      const buildCommonBody = useCallback((action, apply) => ({
        action,
        apply: apply === true,
        ...(activeCodexHome ? { codexHome: activeCodexHome } : {}),
        maskSecrets,
        migrateTools,
        force: forceOverwrite,
        fixFrontmatter,
        skillsTarget,
        stageZst,
        ...(action === "mcp" && selMCP !== null ? { include: toList(selMCP) } : {}),
        ...(action === "skills" && selSkills !== null ? { include: toList(selSkills) } : {}),
      }), [activeCodexHome, maskSecrets, migrateTools, forceOverwrite, fixFrontmatter, skillsTarget, stageZst, selMCP, selSkills]);

      /** 执行单步迁移/检查并记录完整日志 */
      const runSingle = useCallback(async (action, opts = {}) => {
        const apply = opts.apply === true;
        const endpoint = opts.endpoint || "/codex2dsh/migrate";
        const label = t("cat." + action) || action;
        setBusyAction(action);
        try {
          const body = opts.body || buildCommonBody(action, apply);
          const rep = await api(endpoint, body);
          if (action === "mcp" && rep.yamlPreview) setMcpYaml(rep.yamlPreview);
          if (action === "config" && rep.yamlPreview) setConfigYaml(rep.yamlPreview);
          if (action === "instructions" && rep.textPreview) setInstrPreview(rep.textPreview);
          if (action === "ledger" && Array.isArray(rep.entries)) setLedgerEntries(rep.entries);
          pushLog({
            action,
            label: `${label}${apply ? "" : "（" + t("action.preview") + "）"}`,
            ok: rep.ok !== false,
            previewed: rep.previewed === true,
            durationMs: rep.durationMs,
            summary: rep.summary,
            error: rep.error || (rep.ok === false && rep.warnings && rep.warnings[0]) || null,
            warnings: rep.warnings || [],
            nextSteps: rep.nextSteps || [],
            items: rep.items || [],
            raw: rep,
          });
          if (apply) load();
          return rep;
        } catch (err) {
          const msg = String((err && err.message) || err);
          const errRep = { ok: false, error: msg, warnings: [msg], items: [] };
          pushLog({
            action,
            label: `${label}${apply ? "" : "（" + t("action.preview") + "）"}`,
            ok: false,
            error: msg,
            warnings: [msg],
            items: [],
            raw: errRep,
          });
          return errRep;
        } finally {
          setBusyAction(null);
        }
      }, [t, buildCommonBody, pushLog, load]);

      /** 一键批量预览 / 执行（真实进度条 + 保留每一步结果，绝不覆盖失败） */
      const runBatch = useCallback(async (apply) => {
        setConfirmBatch(false);
        const stepsToRun = batchChosen.slice();
        if (apply && installBundleOnQuick && stepsToRun.includes("mcp")) {
          stepsToRun.push("install-mcp-bundle");
        }
        if (stepsToRun.length === 0) return;
        const stepRecords = stepsToRun.map((id) => ({
          id,
          label: t("cat." + id) || id,
          state: "pending",
          report: null,
          logId: null,
        }));
        setBatchState({ running: true, apply, current: 0, total: stepsToRun.length, currentLabel: stepRecords[0].label, steps: stepRecords });

        for (let i = 0; i < stepsToRun.length; i++) {
          const id = stepsToRun[i];
          const label = t("cat." + id) || id;
          stepRecords[i] = { ...stepRecords[i], state: "running" };
          setBatchState({
            running: true, apply, current: i, total: stepsToRun.length,
            currentLabel: label, steps: stepRecords.slice(),
          });

          let rep;
          if (id === "install-mcp-bundle") {
            rep = await runSingle("install-mcp-bundle", {
              apply,
              endpoint: "/codex2dsh/install-mcp-bundle",
              body: {
                ...(activeCodexHome ? { codexHome: activeCodexHome } : {}),
                profile: selectedProfile,
                bundleName,
                apply,
                maskSecrets,
                migrateTools,
                include: selMCP !== null ? toList(selMCP) : undefined,
              },
            });
          } else {
            rep = await runSingle(id, { apply });
          }

          stepRecords[i] = {
            ...stepRecords[i],
            state: rep.ok === false ? "fail" : (rep.warnings && rep.warnings.length > 0 ? "warn" : "ok"),
            report: rep,
          };
          setBatchState({
            running: i + 1 < stepsToRun.length,
            apply,
            current: i + 1,
            total: stepsToRun.length,
            currentLabel: i + 1 < stepsToRun.length ? stepRecords[i + 1].label : "",
            steps: stepRecords.slice(),
          });
        }
        if (apply) load();
      }, [batchChosen, installBundleOnQuick, t, runSingle, activeCodexHome, selectedProfile, bundleName, maskSecrets, migrateTools, selMCP, load]);

      const toggleSet = (setter, name) => {
        setter((prev) => {
          const next = new Set(prev || []);
          if (next.has(name)) next.delete(name); else next.add(name);
          return next;
        });
      };

      const handleCopy = async (key, text) => {
        if (await copyText(text)) {
          setCopiedKey(key);
          setTimeout(() => setCopiedKey((cur) => (cur === key ? "" : cur)), 1800);
        }
      };

      const mcpDetails = (status && status.selectable && status.selectable.mcpDetails) || [];
      const skillDetails = (status && status.selectable && status.selectable.skillsDetails) || [];
      const toolDetails = (status && status.selectable && status.selectable.toolsDetails) || [];
      const profiles = (status && status.profiles) || [];
      const activeProfileObj = profiles.find((p) => p.name === selectedProfile) || profiles[0];

      const filteredMcps = useMemo(() => {
        const q = mcpSearch.trim().toLowerCase();
        if (!q) return mcpDetails;
        return mcpDetails.filter((m) =>
          m.name.toLowerCase().includes(q) || (m.endpoint || "").toLowerCase().includes(q) || (m.transport || "").includes(q));
      }, [mcpDetails, mcpSearch]);

      const filteredSkills = useMemo(() => {
        const q = skillSearch.trim().toLowerCase();
        if (!q) return skillDetails;
        return skillDetails.filter((sk) => sk.name.toLowerCase().includes(q));
      }, [skillDetails, skillSearch]);

      const currentLog = logs.find((l) => l.id === activeLogId) || logs[0] || null;
      const filteredLogItems = useMemo(() => {
        if (!currentLog || !Array.isArray(currentLog.items)) return [];
        if (consoleFilter === "error") return currentLog.items.filter((i) => i.status === "invalid");
        if (consoleFilter === "changed") return currentLog.items.filter((i) => i.status === "migrated" || i.status === "generated" || i.status === "delegated" || i.status === "previewed");
        if (consoleFilter === "skipped") return currentLog.items.filter((i) => i.status === "skipped");
        return currentLog.items;
      }, [currentLog, consoleFilter]);

      const buildDiagText = () => {
        const payload = {
          version: status?.version || "1.0.0",
          codexHome: status?.codexHome,
          dshHome: status?.dshHome,
          profiles: status?.profiles,
          latestLog: currentLog ? {
            action: currentLog.action,
            ok: currentLog.ok,
            durationMs: currentLog.durationMs,
            error: currentLog.error,
            summary: currentLog.summary,
            warnings: currentLog.warnings,
            items: (currentLog.items || []).slice(0, 60),
          } : null,
        };
        return "```json\n" + JSON.stringify(payload, null, 2) + "\n```";
      };

      const enabledMcpCount = mcpDetails.filter((m) => m.enabled).length;
      const disabledMcpCount = mcpDetails.length - enabledMcpCount;
      const sessStats = (status && status.sessionStats) || { count: 0, plainCount: 0, zstCount: 0, archivedCount: 0 };
      const memStats = (status && status.memoryStats) || { enabled: true, fileCount: 0, sqliteCount: 0 };
      const instrAssets = ((status && status.assets) || []).filter((a) => a.kind === "instruction");

      return h("div", { className: "c2d-root" }, [
        // ── 顶部工作台头卡片 ──────────────────────────────────────────────
        h("div", { key: "header", className: "c2d-card c2d-header" }, [
          h("div", { key: "top", className: "c2d-header-top" }, [
            h("div", { key: "t", className: "c2d-title-wrap" }, [
              h("div", { key: "tr", className: "c2d-title-row" }, [
                h("h2", { key: "h2", className: "c2d-title" }, t("header.title")),
                h("span", { key: "ver", className: "c2d-ver" }, "v" + ((status && status.version) || "1.0.0")),
                activeProfileObj && h("span", {
                  key: "prof",
                  className: pillClass(activeProfileObj.merged ? "ok" : "warn"),
                }, `${activeProfileObj.name} · ${activeProfileObj.merged ? t("header.profileActive") : t("header.profilePending")}`),
              ]),
              h("div", { key: "sub", className: "c2d-subtitle" }, t("header.subtitle")),
            ]),
            h("div", { key: "acts", className: "c2d-actions" }, [
              h("button", { key: "ref", className: "c2d-btn", disabled: loading, onClick: () => load() }, loading ? t("action.busy") : t("header.refresh")),
              h("button", { key: "doc", className: "c2d-btn", disabled: Boolean(busyAction), onClick: () => { setActiveTab("diag"); runSingle("doctor", { apply: false }); } }, t("header.doctor")),
              h("button", { key: "ver", className: "c2d-btn c2d-btn-primary", disabled: Boolean(busyAction), onClick: () => { setActiveTab("diag"); runSingle("verify", { apply: false }); } }, t("header.verify")),
            ]),
          ]),

          // 路径与目标元数据栏
          h("div", { key: "meta", className: "c2d-meta-bar" }, [
            h("span", { key: "l1", className: "c2d-muted" }, t("header.codexHome") + ":"),
            h("input", {
              key: "inp",
              className: "c2d-input c2d-mono",
              style: { flex: "1 1 240px", minWidth: 180 },
              value: codexHomeInput,
              onChange: (e) => setCodexHomeInput(e.target.value),
              placeholder: "~/.codex",
            }),
            h("button", {
              key: "go",
              className: "c2d-btn c2d-btn-sm",
              onClick: () => {
                setSelMCP(null);
                setSelSkills(null);
                setActiveCodexHome(codexHomeInput.trim());
              },
            }, t("header.applyPath")),
            status && status.codexRealPath && h("span", { key: "rp", className: "c2d-pill c2d-pill-info" }, `${t("header.junction")}: ${status.codexRealPath}`),
            status && status.dshHome && h("span", { key: "dh", className: "c2d-muted c2d-mono" }, `${t("header.dshHome")}: ${status.dshHome}`),
          ]),

          // 凭据安全隔离提示条
          status && status.secrets && status.secrets.length > 0 && h("div", { key: "sec", className: "c2d-banner c2d-banner-warn" }, [
            h("div", { key: "s1" }, `🛡 ${t("header.secretsBanner")}：${status.secrets.map((s) => s.name).join(" · ")}`),
          ]),

          // 顶层加载错误
          loadErr && h("div", { key: "lerr", className: "c2d-banner c2d-banner-err" }, loadErr),
        ]),

        // ── 6 格资产概览 KPI 条（点击直达对应功能页） ─────────────────────
        h("div", { key: "kpis", className: "c2d-kpi-grid" }, [
          h("button", { key: "kmcp", type: "button", className: "c2d-kpi", onClick: () => setActiveTab("mcp") }, [
            h("div", { key: "l", className: "c2d-kpi-label" }, t("kpi.mcp")),
            h("div", { key: "v", className: "c2d-kpi-val" }, String(enabledMcpCount)),
            h("div", { key: "s", className: "c2d-kpi-sub" }, disabledMcpCount > 0 ? fmt(t("kpi.sub.mcp"), { disabled: disabledMcpCount, tools: toolDetails.length }) : fmt(t("kpi.sub.tools"), { tools: toolDetails.length })),
          ]),
          h("button", { key: "ksk", type: "button", className: "c2d-kpi", onClick: () => setActiveTab("skills") }, [
            h("div", { key: "l", className: "c2d-kpi-label" }, t("kpi.skills")),
            h("div", { key: "v", className: "c2d-kpi-val" }, String(skillDetails.length)),
            h("div", { key: "s", className: "c2d-kpi-sub" }, fmt(t("kpi.sub.selected"), { n: selSkills ? selSkills.size : 0 })),
          ]),
          h("button", { key: "kins", type: "button", className: "c2d-kpi", onClick: () => setActiveTab("docs") }, [
            h("div", { key: "l", className: "c2d-kpi-label" }, t("kpi.instructions")),
            h("div", { key: "v", className: "c2d-kpi-val" }, String(instrAssets.length)),
            h("div", { key: "s", className: "c2d-kpi-sub" }, instrAssets.map((a) => a.name).join(", ") || t("kpi.sub.none")),
          ]),
          h("button", { key: "kmem", type: "button", className: "c2d-kpi", onClick: () => setActiveTab("docs") }, [
            h("div", { key: "l", className: "c2d-kpi-label" }, t("kpi.memory")),
            h("div", { key: "v", className: "c2d-kpi-val" }, String(memStats.fileCount)),
            h("div", { key: "s", className: "c2d-kpi-sub" }, fmt(t("kpi.sub.mem"), { sql: memStats.sqliteCount, state: status?.mnemonDetected ? t("state.ready") : t("state.notInstalled") })),
          ]),
          h("button", { key: "ksess", type: "button", className: "c2d-kpi", onClick: () => setActiveTab("sessions") }, [
            h("div", { key: "l", className: "c2d-kpi-label" }, t("kpi.sessions")),
            h("div", { key: "v", className: "c2d-kpi-val" }, String(sessStats.count || 0)),
            h("div", { key: "s", className: "c2d-kpi-sub" }, `.zst ${sessStats.zstCount || 0} · .jsonl ${sessStats.plainCount || 0}`),
          ]),
          h("button", { key: "ksec", type: "button", className: "c2d-kpi", onClick: () => setActiveTab("diag") }, [
            h("div", { key: "l", className: "c2d-kpi-label" }, t("kpi.secrets")),
            h("div", { key: "v", className: "c2d-kpi-val" }, String((status && status.secrets ? status.secrets.length : 0))),
            h("div", { key: "s", className: "c2d-kpi-sub" }, fmt(t("kpi.sub.ledger"), { n: (status && status.ledgerCount) || 0 })),
          ]),
        ]),

        // ── 分段导航栏 ────────────────────────────────────────────────────
        h("div", { key: "tabs", className: "c2d-tabs" }, [
          ["quick", "tab.quick"],
          ["mcp", "tab.mcp"],
          ["skills", "tab.skills"],
          ["docs", "tab.docs"],
          ["sessions", "tab.sessions"],
          ["diag", "tab.diag"],
        ].map(([id, key]) =>
          h("button", {
            key: id,
            type: "button",
            className: "c2d-tab" + (activeTab === id ? " active" : ""),
            onClick: () => {
              setActiveTab(id);
              if (id === "diag" && ledgerEntries === null) runSingle("ledger", { apply: false });
            },
          }, t(key)),
        )),

        // ── Tab 1：一键迁移 ───────────────────────────────────────────────
        activeTab === "quick" && h("div", { key: "tab-quick", className: "c2d-card", style: { display: "flex", flexDirection: "column", gap: 14 } }, [
          h("div", { key: "qh" }, [
            h("div", { key: "qt", className: "c2d-section-title" }, t("quick.title")),
            h("div", { key: "qd", className: "c2d-muted" }, t("quick.hint")),
          ]),

          // 模块勾选网格
          h("div", { key: "mods", className: "c2d-mod-grid" }, BATCH_MODULES.map((m) => {
            const checked = batchChosen.includes(m.id);
            let sub = "";
            if (m.id === "mcp") sub = `${selMCP ? selMCP.size : 0} / ${mcpDetails.length}`;
            else if (m.id === "skills") sub = `${selSkills ? selSkills.size : 0} / ${skillDetails.length}`;
            else if (m.id === "instructions") sub = `${instrAssets.length} 个文件`;
            else if (m.id === "memory") sub = `${memStats.fileCount} 文件`;
            else if (m.id === "memory-import") sub = status?.mnemonDetected ? t("state.ready") : t("state.optional");
            else if (m.id === "config") sub = t("state.readonly");
            return h("label", {
              key: m.id,
              className: "c2d-mod-tile" + (checked ? " checked" : ""),
            }, [
              h("span", { key: "l", className: "c2d-row" }, [
                h("input", {
                  key: "cb",
                  type: "checkbox",
                  checked,
                  onChange: (e) => {
                    const next = new Set(batchChosen);
                    if (e.target.checked) next.add(m.id); else next.delete(m.id);
                    setBatchChosen(BATCH_MODULES.map((x) => x.id).filter((id) => next.has(id)));
                  },
                }),
                h("span", { key: "n", style: { fontWeight: 500 } }, t("cat." + m.id)),
              ]),
              h("span", { key: "s", className: "c2d-pill c2d-pill-neutral" }, sub),
            ]);
          })),

          // 全局选项区
          h("div", { key: "opts", style: { paddingTop: 10, borderTop: "1px solid var(--dsw-alias-border-l1, rgba(0,0,0,0.06))" } }, [
            h("div", { key: "ot", className: "c2d-section-title", style: { fontSize: 13 } }, t("opt.title")),
            h("div", { key: "og", className: "c2d-opt-grid" }, [
              h("label", { key: "o1", className: "c2d-check-row" }, [
                h("input", { type: "checkbox", checked: maskSecrets, onChange: (e) => setMaskSecrets(e.target.checked) }),
                h("div", null, [
                  h("div", { style: { fontWeight: 500 } }, t("opt.maskSecrets")),
                  h("div", { className: "c2d-muted" }, t("opt.maskSecrets.desc")),
                ]),
              ]),
              h("label", { key: "o2", className: "c2d-check-row" }, [
                h("input", { type: "checkbox", checked: migrateTools, onChange: (e) => setMigrateTools(e.target.checked) }),
                h("div", null, [
                  h("div", { style: { fontWeight: 500 } }, t("opt.migrateTools")),
                  h("div", { className: "c2d-muted" }, t("opt.migrateTools.desc")),
                ]),
              ]),
              h("label", { key: "o3", className: "c2d-check-row" }, [
                h("input", { type: "checkbox", checked: forceOverwrite, onChange: (e) => setForceOverwrite(e.target.checked) }),
                h("div", null, [
                  h("div", { style: { fontWeight: 500 } }, t("opt.force")),
                  h("div", { className: "c2d-muted" }, t("opt.force.desc")),
                ]),
              ]),
              h("label", { key: "o4", className: "c2d-check-row" }, [
                h("input", { type: "checkbox", checked: fixFrontmatter, onChange: (e) => setFixFrontmatter(e.target.checked) }),
                h("div", null, [
                  h("div", { style: { fontWeight: 500 } }, t("opt.fixFrontmatter")),
                  h("div", { className: "c2d-muted" }, t("opt.fixFrontmatter.desc")),
                ]),
              ]),
              h("div", { key: "o5", className: "c2d-row", style: { alignItems: "center" } }, [
                h("span", { style: { fontWeight: 500 } }, t("opt.skillsTarget") + ":"),
                h("select", { className: "c2d-select", value: skillsTarget, onChange: (e) => setSkillsTarget(e.target.value) }, [
                  h("option", { key: "dsh", value: "dsh" }, t("opt.skillsTarget.dsh")),
                  h("option", { key: "agents", value: "agents" }, t("opt.skillsTarget.agents")),
                ]),
              ]),
              profiles.length > 0 && h("label", { key: "o6", className: "c2d-check-row" }, [
                h("input", { type: "checkbox", checked: installBundleOnQuick, onChange: (e) => setInstallBundleOnQuick(e.target.checked) }),
                h("div", null, [
                  h("div", { style: { fontWeight: 500 } }, t("opt.installBundle")),
                  h("div", { className: "c2d-muted" }, `${t("opt.profile")}: ${selectedProfile}`),
                ]),
              ]),
            ]),
          ]),

          // 执行按钮区 + 内联确认条（绝不用丑陋阻塞的 window.confirm）
          !confirmBatch
            ? h("div", { key: "qbtns", className: "c2d-row" }, [
                h("button", {
                  key: "p", className: "c2d-btn",
                  disabled: Boolean(busyAction) || batchChosen.length === 0,
                  onClick: () => runBatch(false),
                }, t("quick.previewAll")),
                h("button", {
                  key: "a", className: "c2d-btn c2d-btn-primary",
                  disabled: Boolean(busyAction) || batchChosen.length === 0,
                  onClick: () => setConfirmBatch(true),
                }, t("quick.runSelected")),
              ])
            : h("div", { key: "qconf", className: "c2d-banner c2d-banner-info" }, [
                h("div", { key: "ct", style: { fontWeight: 600 } }, fmt(t("quick.confirmTitle"), { n: batchChosen.length + (installBundleOnQuick && batchChosen.includes("mcp") ? 1 : 0) })),
                h("div", { key: "cl" }, batchChosen.map((id) => t("cat." + id)).join(" → ") + (installBundleOnQuick && batchChosen.includes("mcp") ? ` → ${t("cat.install-mcp-bundle")}` : "")),
                h("div", { key: "cb", className: "c2d-row", style: { marginTop: 4 } }, [
                  h("button", { key: "go", className: "c2d-btn c2d-btn-primary c2d-btn-sm", onClick: () => runBatch(true) }, t("quick.confirmGo")),
                  h("button", { key: "no", className: "c2d-btn c2d-btn-sm", onClick: () => setConfirmBatch(false) }, t("quick.cancel")),
                ]),
              ]),

          // 实时动态进度条 & 逐步骤独立结果（永不丢报错）
          batchState && h("div", { key: "bprog", style: { display: "flex", flexDirection: "column", gap: 8, paddingTop: 6 } }, [
            h("div", { key: "bh", className: "c2d-between" }, [
              h("span", { style: { fontWeight: 600, fontSize: 12 } }, batchState.running
                ? fmt(t("quick.running"), { cur: batchState.current + 1, total: batchState.total, label: batchState.currentLabel })
                : fmt(t("quick.finished"), {
                    ok: batchState.steps.filter((s) => s.state === "ok" || s.state === "warn").length,
                    fail: batchState.steps.filter((s) => s.state === "fail").length,
                    warn: batchState.steps.reduce((acc, s) => acc + ((s.report && s.report.warnings && s.report.warnings.length) || 0), 0),
                  })),
              h("span", { className: "c2d-muted c2d-mono" }, `${Math.round((batchState.current / Math.max(1, batchState.total)) * 100)}%`),
            ]),
            h("div", { key: "track", className: "c2d-progress-track" },
              h("div", {
                className: "c2d-progress-fill",
                style: {
                  width: `${Math.round((batchState.current / Math.max(1, batchState.total)) * 100)}%`,
                  background: batchState.steps.some((s) => s.state === "fail")
                    ? "var(--dsw-alias-state-error-primary, #dc2626)"
                    : "var(--dsw-alias-state-business-primary, #4176e6)",
                },
              }),
            ),
            h("div", { key: "blist", className: "c2d-list" }, batchState.steps.map((st) => {
              const rep = st.report || {};
              const sum = rep.summary || {};
              const errMsg = rep.error || (rep.ok === false && rep.warnings && rep.warnings[0]);
              return h("div", { key: st.id, className: "c2d-list-item", style: { flexDirection: "column", alignItems: "stretch", gap: 4 } }, [
                h("div", { key: "r1", className: "c2d-between" }, [
                  h("div", { key: "l", className: "c2d-row" }, [
                    h("span", { className: pillClass(st.state === "running" ? "info" : st.state) },
                      st.state === "pending" ? "等待" : st.state === "running" ? "执行中…" : st.state === "fail" ? t("badge.fail") : st.state === "warn" ? "完成(有提示)" : t("badge.ok")),
                    h("span", { style: { fontWeight: 600 } }, st.label),
                    st.report && h("span", { className: "c2d-muted" },
                      `迁移/生成 ${sum.migrated ?? 0} · 跳过 ${sum.skipped ?? 0}${sum.invalid ? ` · 无效 ${sum.invalid}` : ""}${sum.warnings ? ` · 警告 ${sum.warnings}` : ""}`),
                  ]),
                  st.report && h("button", {
                    key: "btn",
                    className: "c2d-btn c2d-btn-sm",
                    onClick: () => {
                      const hit = logs.find((l) => l.action === st.id);
                      if (hit) setActiveLogId(hit.id);
                    },
                  }, t("quick.viewDetail")),
                ]),
                errMsg && h("div", { key: "err", className: "c2d-banner c2d-banner-err", style: { padding: "6px 10px" } }, `✖ ${errMsg}`),
              ]);
            })),
          ]),
        ]),

        // ── Tab 2：MCP 服务器 ──────────────────────────────────────────────
        activeTab === "mcp" && h("div", { key: "tab-mcp", style: { display: "flex", flexDirection: "column", gap: 12 } }, [
          h("div", { key: "mcard", className: "c2d-card", style: { display: "flex", flexDirection: "column", gap: 10 } }, [
            h("div", { key: "mh", className: "c2d-between" }, [
              h("div", { key: "ml", className: "c2d-row" }, [
                h("span", { className: "c2d-section-title", style: { margin: 0 } }, t("cat.mcp")),
                h("span", { className: "c2d-pill c2d-pill-neutral" }, fmt(t("action.selected"), { n: selMCP ? selMCP.size : 0, total: mcpDetails.length })),
              ]),
              h("div", { key: "mr", className: "c2d-row" }, [
                h("button", { className: "c2d-btn", disabled: Boolean(busyAction), onClick: () => runSingle("mcp", { apply: false }) }, busyAction === "mcp" ? t("action.busy") : t("action.preview")),
                h("button", { className: "c2d-btn c2d-btn-primary", disabled: Boolean(busyAction), onClick: () => runSingle("mcp", { apply: true }) }, t("action.apply")),
              ]),
            ]),
            h("div", { key: "mtools", className: "c2d-row" }, [
              h("input", {
                key: "q", className: "c2d-input", style: { flex: "1 1 200px" },
                value: mcpSearch, onChange: (e) => setMcpSearch(e.target.value), placeholder: t("mcp.search"),
              }),
              h("button", { key: "all", className: "c2d-btn c2d-btn-sm", onClick: () => setSelMCP(new Set(mcpDetails.map((m) => m.name))) }, t("action.all")),
              h("button", { key: "en", className: "c2d-btn c2d-btn-sm", onClick: () => setSelMCP(new Set(mcpDetails.filter((m) => m.enabled).map((m) => m.name))) }, t("mcp.onlyEnabled")),
              h("button", { key: "no", className: "c2d-btn c2d-btn-sm", onClick: () => setSelMCP(new Set()) }, t("action.none")),
            ]),
            h("div", { key: "mlist", className: "c2d-list" }, filteredMcps.length === 0
              ? h("div", { className: "c2d-list-item c2d-muted" }, "未找到匹配的 MCP 服务器")
              : filteredMcps.map((m) =>
                  h("label", { key: m.name, className: "c2d-list-item", style: { cursor: "pointer" } }, [
                    h("div", { key: "l", className: "c2d-row", style: { minWidth: 0, flex: 1 } }, [
                      h("input", { type: "checkbox", checked: Boolean(selMCP && selMCP.has(m.name)), onChange: () => toggleSet(setSelMCP, m.name) }),
                      h("span", { className: "c2d-mono", style: { fontWeight: 600 } }, m.name),
                      h("span", { className: pillClass(m.transport === "streamable-http" ? "info" : "neutral") }, m.transport),
                      !m.enabled && h("span", { className: pillClass("warn") }, "已禁用"),
                      m.secretsCount > 0 && h("span", { className: pillClass("warn") }, `${m.secretsCount} 处敏感值`),
                      m.hasBearerEnv && h("span", { className: pillClass("ok") }, "Bearer 环境变量"),
                      m.partial && m.partial.length > 0 && h("span", { className: pillClass("err") }, `部分解析: ${m.partial.join(",")}`),
                    ]),
                    h("span", { key: "r", className: "c2d-muted c2d-mono", style: { maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, m.endpoint || "—"),
                  ]))),
            toolDetails.length > 0 && h("div", { key: "td", className: "c2d-muted" },
              `检测到本地工具目录：${toolDetails.map((x) => `${x.name} (${(x.size / 1024).toFixed(1)} KB)`).join(" · ")}`),
          ]),

          // DSH 0.3 Local Bundle 安装卡片
          h("div", { key: "bcard", className: "c2d-card", style: { display: "flex", flexDirection: "column", gap: 8 } }, [
            h("div", { key: "bt", className: "c2d-section-title" }, t("mcp.bundleTitle")),
            h("div", { key: "bd", className: "c2d-muted" }, t("mcp.bundleDesc")),
            h("div", { key: "brow", className: "c2d-row" }, [
              h("span", { className: "c2d-muted" }, t("opt.profile") + ":"),
              h("select", { className: "c2d-select", value: selectedProfile, onChange: (e) => setSelectedProfile(e.target.value) },
                (profiles.length ? profiles.map((p) => p.name) : ["desktop"]).map((p) => h("option", { key: p, value: p }, p))),
              h("input", {
                className: "c2d-input c2d-mono", style: { width: 170 },
                value: bundleName, onChange: (e) => setBundleName(e.target.value),
              }),
              h("button", {
                className: "c2d-btn",
                disabled: Boolean(busyAction),
                onClick: () => runSingle("install-mcp-bundle", {
                  apply: false,
                  endpoint: "/codex2dsh/install-mcp-bundle",
                  body: { ...(activeCodexHome ? { codexHome: activeCodexHome } : {}), profile: selectedProfile, bundleName, apply: false, maskSecrets, migrateTools, include: selMCP !== null ? toList(selMCP) : undefined },
                }),
              }, t("mcp.bundlePreview")),
              h("button", {
                className: "c2d-btn c2d-btn-accent",
                disabled: Boolean(busyAction),
                onClick: () => runSingle("install-mcp-bundle", {
                  apply: true,
                  endpoint: "/codex2dsh/install-mcp-bundle",
                  body: { ...(activeCodexHome ? { codexHome: activeCodexHome } : {}), profile: selectedProfile, bundleName, apply: true, maskSecrets, migrateTools, include: selMCP !== null ? toList(selMCP) : undefined },
                }),
              }, t("mcp.bundleInstall")),
            ]),
          ]),

          // YAML 预览框
          mcpYaml && h("div", { key: "myaml", className: "c2d-card" }, [
            h("div", { className: "c2d-between" }, [
              h("span", { className: "c2d-section-title", style: { margin: 0 } }, t("mcp.yamlPreview")),
              h("button", { className: "c2d-btn c2d-btn-sm", onClick: () => handleCopy("mcpYaml", mcpYaml) }, copiedKey === "mcpYaml" ? t("action.copied") : t("action.copy")),
            ]),
            h("pre", { className: "c2d-code" }, mcpYaml),
          ]),
        ]),

        // ── Tab 3：技能 ───────────────────────────────────────────────────
        activeTab === "skills" && h("div", { key: "tab-skills", className: "c2d-card", style: { display: "flex", flexDirection: "column", gap: 10 } }, [
          h("div", { key: "sh", className: "c2d-between" }, [
            h("div", { className: "c2d-row" }, [
              h("span", { className: "c2d-section-title", style: { margin: 0 } }, t("cat.skills")),
              h("span", { className: "c2d-pill c2d-pill-neutral" }, fmt(t("action.selected"), { n: selSkills ? selSkills.size : 0, total: skillDetails.length })),
            ]),
            h("div", { className: "c2d-row" }, [
              h("button", { className: "c2d-btn", disabled: Boolean(busyAction), onClick: () => runSingle("skills", { apply: false }) }, busyAction === "skills" ? t("action.busy") : t("action.preview")),
              h("button", { className: "c2d-btn c2d-btn-primary", disabled: Boolean(busyAction), onClick: () => runSingle("skills", { apply: true }) }, t("action.apply")),
            ]),
          ]),
          h("div", { key: "sopts", className: "c2d-row" }, [
            h("span", { className: "c2d-muted" }, t("opt.skillsTarget") + ":"),
            h("select", { className: "c2d-select", value: skillsTarget, onChange: (e) => setSkillsTarget(e.target.value) }, [
              h("option", { key: "dsh", value: "dsh" }, t("opt.skillsTarget.dsh")),
              h("option", { key: "agents", value: "agents" }, t("opt.skillsTarget.agents")),
            ]),
            h("label", { className: "c2d-row", style: { cursor: "pointer" } }, [
              h("input", { type: "checkbox", checked: fixFrontmatter, onChange: (e) => setFixFrontmatter(e.target.checked) }),
              h("span", null, t("opt.fixFrontmatter")),
            ]),
          ]),
          h("div", { key: "stools", className: "c2d-row" }, [
            h("input", {
              key: "q", className: "c2d-input", style: { flex: "1 1 180px" },
              value: skillSearch, onChange: (e) => setSkillSearch(e.target.value), placeholder: t("skills.search"),
            }),
            h("input", {
              key: "ex", className: "c2d-input", style: { flex: "1 1 200px" },
              value: excludePrefixText, onChange: (e) => setExcludePrefixText(e.target.value), placeholder: t("skills.excludePlaceholder"),
            }),
            h("button", {
              key: "exb", className: "c2d-btn c2d-btn-sm",
              onClick: () => {
                const prefixes = excludePrefixText.split(",").map((s) => s.trim()).filter(Boolean);
                if (!prefixes.length) return;
                setSelSkills(new Set(skillDetails.map((s) => s.name).filter((n) => !prefixes.some((p) => n.startsWith(p)))));
              },
            }, t("skills.applyExclude")),
            h("button", { key: "all", className: "c2d-btn c2d-btn-sm", onClick: () => setSelSkills(new Set(skillDetails.map((s) => s.name))) }, t("action.all")),
            h("button", { key: "no", className: "c2d-btn c2d-btn-sm", onClick: () => setSelSkills(new Set()) }, t("action.none")),
          ]),
          h("div", { key: "slist", className: "c2d-list" }, filteredSkills.length === 0
            ? h("div", { className: "c2d-list-item c2d-muted" }, "未发现候选技能目录")
            : filteredSkills.map((sk) =>
                h("label", { key: sk.name, className: "c2d-list-item", style: { cursor: "pointer" } }, [
                  h("div", { className: "c2d-row" }, [
                    h("input", { type: "checkbox", checked: Boolean(selSkills && selSkills.has(sk.name)), onChange: () => toggleSet(setSelSkills, sk.name) }),
                    h("span", { className: "c2d-mono", style: { fontWeight: 600 } }, sk.name),
                    sk.conflicted && h("span", { className: pillClass("warn") }, "同名冲突"),
                    !sk.hasFrontmatter && h("span", { className: pillClass("warn") }, "缺 frontmatter"),
                    sk.extraDirs && sk.extraDirs.length > 0 && h("span", { className: pillClass("neutral") }, sk.extraDirs.slice(0, 3).join(", ")),
                  ]),
                  h("span", { className: "c2d-muted", style: { fontSize: 11 } }, sk.note || (sk.status === "ok" ? "可迁移" : sk.status)),
                ]))),
        ]),

        // ── Tab 4：指令与记忆 ──────────────────────────────────────────────
        activeTab === "docs" && h("div", { key: "tab-docs", style: { display: "flex", flexDirection: "column", gap: 12 } }, [
          h("div", { key: "icard", className: "c2d-card", style: { display: "flex", flexDirection: "column", gap: 8 } }, [
            h("div", { className: "c2d-between" }, [
              h("div", null, [
                h("div", { className: "c2d-section-title" }, t("docs.instrTitle")),
                h("div", { className: "c2d-muted" }, t("docs.instrDesc")),
              ]),
              h("div", { className: "c2d-row" }, [
                h("button", { className: "c2d-btn", disabled: Boolean(busyAction), onClick: () => runSingle("instructions", { apply: false }) }, t("action.preview")),
                h("button", { className: "c2d-btn c2d-btn-primary", disabled: Boolean(busyAction), onClick: () => runSingle("instructions", { apply: true }) }, t("action.apply")),
              ]),
            ]),
            instrPreview && h("pre", { className: "c2d-code" }, instrPreview),
          ]),
          h("div", { key: "mcard", className: "c2d-card" }, [
            h("div", { className: "c2d-between" }, [
              h("div", null, [
                h("div", { className: "c2d-section-title" }, t("docs.memTitle")),
                h("div", { className: "c2d-muted" }, t("docs.memDesc")),
              ]),
              h("div", { className: "c2d-row" }, [
                h("button", { className: "c2d-btn", disabled: Boolean(busyAction), onClick: () => runSingle("memory", { apply: false }) }, t("action.preview")),
                h("button", { className: "c2d-btn c2d-btn-primary", disabled: Boolean(busyAction), onClick: () => runSingle("memory", { apply: true }) }, t("action.apply")),
              ]),
            ]),
          ]),
          h("div", { key: "mncard", className: "c2d-card" }, [
            h("div", { className: "c2d-between" }, [
              h("div", null, [
                h("div", { className: "c2d-row" }, [
                  h("span", { className: "c2d-section-title", style: { margin: 0 } }, t("docs.mnemonTitle")),
                  h("span", { className: pillClass(status?.mnemonDetected ? "ok" : "neutral") }, status?.mnemonDetected ? "检测到 ~/.mnemon" : "未检测到 ~/.mnemon"),
                ]),
                h("div", { className: "c2d-muted", style: { marginTop: 4 } }, t("docs.mnemonDesc")),
              ]),
              h("div", { className: "c2d-row" }, [
                h("button", { className: "c2d-btn", disabled: Boolean(busyAction), onClick: () => runSingle("memory-import", { apply: false }) }, t("action.preview")),
                h("button", { className: "c2d-btn c2d-btn-accent", disabled: Boolean(busyAction), onClick: () => runSingle("memory-import", { apply: true }) }, t("action.apply")),
              ]),
            ]),
          ]),
        ]),

        // ── Tab 5：会话与配置 ──────────────────────────────────────────────
        activeTab === "sessions" && h("div", { key: "tab-sessions", style: { display: "flex", flexDirection: "column", gap: 12 } }, [
          h("div", { key: "scard", className: "c2d-card", style: { display: "flex", flexDirection: "column", gap: 10 } }, [
            h("div", { className: "c2d-between" }, [
              h("div", null, [
                h("div", { className: "c2d-row" }, [
                  h("span", { className: "c2d-section-title", style: { margin: 0 } }, t("sessions.title")),
                  h("span", { className: pillClass(status?.chatImportDetected ? "ok" : "warn") }, status?.chatImportDetected ? "dsh-chat-import 已就绪" : "未检测到 dsh-chat-import"),
                ]),
                h("div", { className: "c2d-muted", style: { marginTop: 4 } },
                  `共 ${sessStats.count || 0} 个会话（.jsonl: ${sessStats.plainCount || 0} · .jsonl.zst: ${sessStats.zstCount || 0} · 归档: ${sessStats.archivedCount || 0}），约 ${((sessStats.bytes || 0) / 1024 / 1024).toFixed(1)} MB`),
              ]),
              h("div", { className: "c2d-row" }, [
                h("button", { className: "c2d-btn", disabled: Boolean(busyAction), onClick: () => runSingle("sessions", { apply: false }) }, t("action.preview")),
                h("button", { className: "c2d-btn c2d-btn-primary", disabled: Boolean(busyAction), onClick: () => runSingle("sessions", { apply: true }) }, t("action.apply")),
              ]),
            ]),
            sessStats.zstCount > 0 && h("label", { className: "c2d-check-row" }, [
              h("input", { type: "checkbox", checked: stageZst, onChange: (e) => setStageZst(e.target.checked) }),
              h("span", null, t("sessions.stageZst")),
            ]),
            h("div", { className: "c2d-row", style: { paddingTop: 8, borderTop: "1px solid var(--dsw-alias-border-l1, rgba(0,0,0,0.06))" } }, [
              h("button", {
                className: "c2d-btn c2d-btn-sm", disabled: Boolean(busyAction),
                onClick: () => runSingle("backfill-titles", { apply: false, endpoint: "/codex2dsh/backfill-titles", body: { ...(activeCodexHome ? { codexHome: activeCodexHome } : {}), apply: false } }),
              }, `${t("sessions.fixTitles")}（${t("action.preview")}）`),
              h("button", {
                className: "c2d-btn c2d-btn-sm", disabled: Boolean(busyAction),
                onClick: () => runSingle("backfill-titles", { apply: true, endpoint: "/codex2dsh/backfill-titles", body: { ...(activeCodexHome ? { codexHome: activeCodexHome } : {}), apply: true } }),
              }, `${t("sessions.fixTitles")}（${t("action.apply")}）`),
              h("button", {
                className: "c2d-btn c2d-btn-sm", disabled: Boolean(busyAction),
                onClick: () => runSingle("regroup", { apply: false, endpoint: "/codex2dsh/regroup", body: { ...(activeCodexHome ? { codexHome: activeCodexHome } : {}), apply: false } }),
              }, `${t("sessions.regroup")}（${t("action.preview")}）`),
              h("button", {
                className: "c2d-btn c2d-btn-sm", disabled: Boolean(busyAction),
                onClick: () => runSingle("regroup", { apply: true, endpoint: "/codex2dsh/regroup", body: { ...(activeCodexHome ? { codexHome: activeCodexHome } : {}), apply: true } }),
              }, `${t("sessions.regroup")}（${t("action.apply")}）`),
              h("button", {
                className: "c2d-btn c2d-btn-sm", disabled: Boolean(busyAction),
                onClick: () => runSingle("repair-titles", { apply: false, endpoint: "/codex2dsh/repair-titles", body: { apply: false } }),
              }, t("sessions.repairCheck")),
            ]),
          ]),

          h("div", { key: "ccard", className: "c2d-card", style: { display: "flex", flexDirection: "column", gap: 8 } }, [
            h("div", { className: "c2d-between" }, [
              h("div", null, [
                h("div", { className: "c2d-section-title" }, t("sessions.configTitle")),
                h("div", { className: "c2d-muted" }, t("sessions.configDesc")),
              ]),
              h("div", { className: "c2d-row" }, [
                h("button", { className: "c2d-btn", disabled: Boolean(busyAction), onClick: () => runSingle("config", { apply: false }) }, t("action.preview")),
                h("button", { className: "c2d-btn c2d-btn-primary", disabled: Boolean(busyAction), onClick: () => runSingle("config", { apply: true }) }, t("action.apply")),
              ]),
            ]),
            configYaml && h("div", null, [
              h("div", { className: "c2d-between", style: { marginTop: 4 } }, [
                h("span", { className: "c2d-muted" }, "settings-suggest.yml 预览"),
                h("button", { className: "c2d-btn c2d-btn-sm", onClick: () => handleCopy("cfgYaml", configYaml) }, copiedKey === "cfgYaml" ? t("action.copied") : t("action.copy")),
              ]),
              h("pre", { className: "c2d-code" }, configYaml),
            ]),
          ]),
        ]),

        // ── Tab 6：体检与台账 ──────────────────────────────────────────────
        activeTab === "diag" && h("div", { key: "tab-diag", className: "c2d-card", style: { display: "flex", flexDirection: "column", gap: 12 } }, [
          h("div", { className: "c2d-between" }, [
            h("span", { className: "c2d-section-title", style: { margin: 0 } }, t("diag.title")),
            h("div", { className: "c2d-row" }, [
              h("button", { className: "c2d-btn", disabled: Boolean(busyAction), onClick: () => runSingle("doctor", { apply: false }) }, t("cat.doctor")),
              h("button", { className: "c2d-btn c2d-btn-primary", disabled: Boolean(busyAction), onClick: () => runSingle("verify", { apply: false }) }, t("cat.verify")),
              h("button", { className: "c2d-btn", disabled: Boolean(busyAction), onClick: () => runSingle("ledger", { apply: false }) }, t("cat.ledger")),
            ]),
          ]),
          h("div", { className: "c2d-list" }, !ledgerEntries || ledgerEntries.length === 0
            ? h("div", { className: "c2d-list-item c2d-muted" }, t("diag.ledgerEmpty"))
            : ledgerEntries.slice().reverse().map((e, i) =>
                h("div", { key: i, className: "c2d-list-item" }, [
                  h("div", { className: "c2d-row" }, [
                    h("span", { className: pillClass(e.status) }, e.status || "ok"),
                    h("span", { className: "c2d-mono", style: { fontWeight: 600 } }, e.tool),
                    h("span", { className: "c2d-muted c2d-mono" }, e.target || ""),
                  ]),
                  h("span", { className: "c2d-muted", style: { fontSize: 11 } }, e.ts ? String(e.ts).slice(0, 19).replace("T", " ") : ""),
                ]))),
        ]),

        // ── 底部持久执行输出与诊断控制台（永不吞错、可切换历史、一键复制报告） ──
        h("div", { key: "console", className: "c2d-card", style: { display: "flex", flexDirection: "column", gap: 10 } }, [
          h("div", { key: "ch", className: "c2d-between" }, [
            h("div", { className: "c2d-row" }, [
              h("span", { className: "c2d-section-title", style: { margin: 0 } }, t("console.title")),
              logs.length > 0 && h("span", { className: "c2d-pill c2d-pill-neutral" }, fmt(t("console.records"), { n: logs.length })),
            ]),
            h("div", { className: "c2d-row" }, [
              currentLog && h("button", {
                key: "cp", className: "c2d-btn c2d-btn-sm",
                onClick: () => handleCopy("diag", buildDiagText()),
              }, copiedKey === "diag" ? t("action.copied") : t("console.copyDiag")),
              logs.length > 0 && h("button", {
                key: "clr", className: "c2d-btn c2d-btn-sm",
                onClick: () => { setLogs([]); setActiveLogId(null); },
              }, t("console.clear")),
            ]),
          ]),

          // 历史运行切换标签
          logs.length > 1 && h("div", { key: "hist", className: "c2d-console-tabs" }, logs.slice(0, 8).map((lg) =>
            h("button", {
              key: lg.id,
              type: "button",
              className: "c2d-btn c2d-btn-sm" + (currentLog && currentLog.id === lg.id ? " c2d-btn-primary" : ""),
              onClick: () => setActiveLogId(lg.id),
            }, `${lg.ok ? "✔" : "✖"} ${lg.label} (${lg.ts})`))),

          !currentLog
            ? h("div", { key: "empty", className: "c2d-muted" }, t("console.empty"))
            : h("div", { key: "body", style: { display: "flex", flexDirection: "column", gap: 8 } }, [
                h("div", { key: "sum", className: "c2d-between" }, [
                  h("div", { className: "c2d-row" }, [
                    h("span", { className: pillClass(currentLog.ok ? (currentLog.previewed ? "previewed" : "ok") : "fail") },
                      currentLog.ok ? (currentLog.previewed ? t("badge.previewed") : t("badge.ok")) : t("badge.fail")),
                    h("span", { style: { fontWeight: 600 } }, currentLog.label),
                    currentLog.durationMs != null && h("span", { className: "c2d-muted c2d-mono" }, `${currentLog.durationMs}ms`),
                    currentLog.summary && h("span", { className: "c2d-muted" },
                      `迁移/生成 ${currentLog.summary.migrated ?? 0} · 跳过 ${currentLog.summary.skipped ?? 0} · 无效 ${currentLog.summary.invalid ?? 0} · 警告 ${currentLog.summary.warnings ?? 0}`),
                  ]),
                  h("div", { className: "c2d-row" }, [
                    ["all", "console.filterAll"],
                    ["error", "console.filterError"],
                    ["changed", "console.filterChanged"],
                    ["skipped", "console.filterSkipped"],
                  ].map(([fk, fl]) =>
                    h("button", {
                      key: fk,
                      type: "button",
                      className: "c2d-btn c2d-btn-sm" + (consoleFilter === fk ? " c2d-btn-primary" : ""),
                      onClick: () => setConsoleFilter(fk),
                    }, t(fl)))),
                ]),

                // 醒目红色报错框
                (!currentLog.ok || currentLog.error) && h("div", { key: "errbox", className: "c2d-banner c2d-banner-err" }, [
                  h("div", { style: { fontWeight: 600 } }, `✖ ${t("console.errorTitle")}`),
                  h("div", null, currentLog.error || (currentLog.warnings && currentLog.warnings[0]) || "执行返回失败，请检查下方条目明细"),
                ]),

                // 警告框
                currentLog.warnings && currentLog.warnings.length > 0 && h("div", { key: "warnbox", className: "c2d-banner c2d-banner-warn" }, [
                  h("div", { style: { fontWeight: 600 } }, `⚠ ${t("console.warningsTitle")} (${currentLog.warnings.length})`),
                  ...currentLog.warnings.map((w, i) => h("div", { key: i }, "• " + w)),
                ]),

                // 下一步指引
                currentLog.nextSteps && currentLog.nextSteps.length > 0 && h("div", { key: "nextbox", className: "c2d-banner c2d-banner-info" }, [
                  h("div", { style: { fontWeight: 600 } }, `→ ${t("console.nextStepsTitle")}`),
                  ...currentLog.nextSteps.map((s, i) => h("div", { key: i }, "• " + s)),
                ]),

                // 明细条目列表
                filteredLogItems.length > 0 && h("div", { key: "items", className: "c2d-list" }, filteredLogItems.slice(0, 80).map((it, i) =>
                  h("div", { key: i, className: "c2d-list-item" }, [
                    h("div", { className: "c2d-row", style: { flex: 1, minWidth: 0 } }, [
                      h("span", { className: pillClass(it.status) }, t("badge." + it.status) || it.status),
                      h("span", { className: "c2d-pill c2d-pill-neutral" }, t(KIND_LABEL[it.kind] || "kind.other")),
                      h("span", { className: "c2d-mono", style: { fontWeight: 600 } }, it.name),
                      it.note && h("span", { className: "c2d-muted" }, it.note),
                    ]),
                    it.target && h("span", { className: "c2d-muted c2d-mono", style: { maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, it.target),
                  ]))),
              ]),
        ]),
      ]);
    }

    // ── 插件入口（Cordis client：全世代 DSH 0.1 / 0.2 / 0.3 兼容） ──────────
    const name = "codex2dsh";
    const inject = ["slots", "locale"];

    function apply(ctx) {
      let localeSvc = null;
      const locale = ctx.get && ctx.get("locale");
      if (locale && typeof locale.register === "function" && typeof locale.bind === "function") {
        localeSvc = locale;
        ctx.effect(() => locale.register(NS, { zh: DICT.zh, en: DICT.en }));
      }
      const t = (key) => {
        if (localeSvc) return localeSvc.bind(NS)(key);
        return DICT.zh[key] || key;
      };
      const label = () => t("settings.tab");

      // 1) DSH 0.3+ 设置页独立一级导航（settings.section + settings.section.icon）
      ctx.slots.inject("settings.section.icon", () =>
        ctx.slots.register(
          { name: "settings.section.icon", id: "codex2dsh" },
          (props) => h(NavIcon, { size: props && props.size }),
        ));
      ctx.slots.inject("settings.section", () =>
        ctx.slots.register(
          { name: "settings.section", id: "codex2dsh", order: 45, label, locale: NS, inject: () => ({}) },
          () => h(MigrateTab, { t }),
        ));

      // 2) DSH 0.2/0.3 插件管理页配置位（设置 → 插件 → codex2dsh）
      ctx.slots.inject("plugins.bundle.config", () =>
        ctx.slots.register(
          { name: "plugins.bundle.config", key: "codex2dsh", label },
          () => h(MigrateTab, { t }),
        ));

      // 3) 兼容旧版 DSH（0.1.x settings.plugins.tab；settingsScope 缺席时优雅跳过）
      ctx.slots.inject("settings.plugins.tab", () => {
        const settingsScope = ctx.get && ctx.get("settingsScope");
        if (!settingsScope || typeof settingsScope.bind !== "function") return undefined;
        const scope = settingsScope.bind({ namespace: NS });
        return ctx.slots.register(
          {
            name: "settings.plugins.tab",
            id: "codex2dsh",
            order: 45,
            label,
            locale: NS,
            inject: () => ({ scope }),
          },
          () => h(MigrateTab, { t }),
        );
      });
    }

    module.exports = { name, inject, apply, MigrateTab };
    return module.exports;
  },
});
