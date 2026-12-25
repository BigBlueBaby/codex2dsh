// lib/command.mjs —— DSH 斜杠命令注册（/codex2dsh）
//
// 消费 host 可选 commands 服务（headless 下跳过）；支持：
//   /codex2dsh preview | status | doctor | verify | help

import { scanCodexHome } from './scan.mjs'
import { runDoctor } from './doctor.mjs'
import { verifyMigration } from './verify.mjs'
import { resolveCodexHome, resolveDshHome } from './paths.mjs'

/** 格式化精简报告文本供聊天窗口展示 */
function formatBriefReport(title, report) {
  const sum = report.summary || {}
  const lines = [
    `### ${title}`,
    `状态：${report.ok ? '正常' : '存在问题'} · 迁移/生成 ${sum.migrated ?? 0} · 跳过 ${sum.skipped ?? 0} · 无效 ${sum.invalid ?? 0} · 警告 ${sum.warnings ?? 0}`,
  ]
  for (const it of (report.items || []).slice(0, 20)) {
    lines.push(`- [${it.status}] ${it.name}${it.note ? `：${it.note}` : ''}`)
  }
  if ((report.warnings || []).length > 0) {
    lines.push('', '**提示/警告：**')
    for (const w of report.warnings.slice(0, 10)) lines.push(`- ⚠ ${w}`)
  }
  return lines.join('\n')
}

/**
 * 注册 /codex2dsh 斜杠命令（返回 disposer；不兼容时静默返回 noop）。
 */
export function registerCommands(ctx, commands, ledgerDir) {
  if (!commands || typeof commands.register !== 'function') return () => {}
  try {
    const disposer = commands.register({
      id: 'codex2dsh',
      name: 'codex2dsh',
      description: 'Codex → DSH 迁移快捷命令（支持 preview / doctor / verify / help）',
      async handler(input) {
        const raw = typeof input === 'string' ? input : String(input?.rawInput ?? '')
        const sub = raw.trim().split(/\s+/)[0]?.toLowerCase() || 'preview'
        const codexHome = resolveCodexHome()
        const dshHome = resolveDshHome()
        if (sub === 'help') {
          return [
            '**codex2dsh 快捷命令**：',
            '- `/codex2dsh preview` — 只读扫描 ~/.codex 资产清单',
            '- `/codex2dsh doctor` — 迁移前后健康体检',
            '- `/codex2dsh verify` — 验证 MCP 挂载、工具可执行与 AGENTS.md 引用',
            '- 更多交互操作请打开「设置 → Codex 迁移」面板或运行终端 `codex2dsh ui`',
          ].join('\n')
        }
        if (sub === 'doctor') {
          return formatBriefReport('Codex → DSH 迁移体检', await runDoctor(codexHome, { ledgerDir, dshHome }))
        }
        if (sub === 'verify') {
          return formatBriefReport('Codex → DSH 可调用性验证', await verifyMigration(codexHome, dshHome, { ledgerDir }))
        }
        const scan = scanCodexHome(codexHome)
        return formatBriefReport(`Codex 资产扫描（${codexHome}）`, {
          ok: true,
          summary: { migrated: 0, skipped: scan.items.filter((i) => i.status === 'skipped').length, invalid: 0, warnings: scan.warnings.length },
          items: scan.items,
          warnings: scan.warnings,
        })
      },
    })
    return typeof disposer === 'function' ? disposer : () => {}
  } catch {
    return () => {}
  }
}
