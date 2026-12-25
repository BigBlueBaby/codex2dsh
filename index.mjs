// index.mjs —— codex2dsh 插件入口（薄组合层）
//
// 兼容 DSH 0.1.x / 0.2.x / 0.3.x：
//   - 核心工具面经 ctx.tools.register 注册（含 effect 卸载清理）；
//   - 斜杠命令（/codex2dsh）经可选 commands 服务注册；
//   - Web 面板路由经可选 webServer 服务注册（经 effect 管理生命周期，防 HMR 重复注册报错）；
//   - Browser 侧 client（client/index.js）适配 settings.section / plugins.bundle.config / 旧版 settings.plugins.tab。

import { resolveLedgerDir } from './lib/paths.mjs'
import { registerTools } from './lib/tools.mjs'
import { registerCommands } from './lib/command.mjs'
import { registerPanelRoutes } from './lib/panel.mjs'

// 必需 host 服务（缺失则插件不激活）
const inject = ['fs', 'tools']

function apply(ctx) {
  const ledgerDir = resolveLedgerDir()

  // 1) 注册迁移工具（核心面）
  registerTools(ctx, ledgerDir)

  // 2) 斜杠命令（可选服务，延后注册；headless 下不执行）
  ctx.inject?.(['commands'], (cmdCtx) => {
    const commands = cmdCtx.commands ?? cmdCtx.get?.('commands')
    const dispose = registerCommands(ctx, commands, ledgerDir)
    if (typeof cmdCtx.effect === 'function' && typeof dispose === 'function') {
      cmdCtx.effect(() => dispose)
    }
  })

  // 3) web 面板路由（可选服务，延后注册并随生命周期自动清理）
  ctx.inject?.(['webServer'], (webCtx) => {
    const webServer = webCtx.webServer ?? webCtx.get?.('webServer')
    const dispose = registerPanelRoutes(ctx, webServer, ledgerDir)
    if (typeof webCtx.effect === 'function' && typeof dispose === 'function') {
      webCtx.effect(() => dispose)
    }
  })
}

export { apply, inject }
export const name = 'codex2dsh'
