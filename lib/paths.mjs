// lib/paths.mjs —— 路径常量解析（参数/环境变量覆盖 + Junction/软链真实路径感知）
//
// 约定：
//   CODEX_HOME（默认 ~/.codex）、DSH_HOME（默认 ~/.dsh）、
//   DSH_AGENTS_HOME（默认 ~/.agents）、CODEX2DSH_HOME（默认 $DSH_HOME/codex2dsh）、
//   DSH_MNEMON_HOME（默认 ~/.mnemon）。

import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** 解析 Codex 配置根：优先显式值 > 环境变量 CODEX_HOME > ~/.codex */
export function resolveCodexHome(explicit) {
  return explicit || process.env.CODEX_HOME || join(homedir(), '.codex')
}

/** 解析 DSH 数据根：显式值 > 环境变量 DSH_HOME > ~/.dsh */
export function resolveDshHome(explicit) {
  return explicit || process.env.DSH_HOME || join(homedir(), '.dsh')
}

/** 解析跨代理技能根：显式值 > 环境变量 DSH_AGENTS_HOME > ~/.agents */
export function resolveAgentsHome(explicit) {
  return explicit || process.env.DSH_AGENTS_HOME || join(homedir(), '.agents')
}

/** 解析 DSH 专属技能目录（DSH 0.3 rank 400，高于 ~/.agents/skills 的 rank 500） */
export function resolveDshSkillsDir(dshHome) {
  return join(resolveDshHome(dshHome), 'skills')
}

/** 解析 DSH profiles 目录 */
export function resolveProfilesDir(dshHome) {
  return join(resolveDshHome(dshHome), 'profiles')
}

/** 解析 codex2dsh 数据目录：环境变量 CODEX2DSH_HOME > $DSH_HOME/codex2dsh */
export function resolveCodex2dshHome(dshHome) {
  if (dshHome) return join(dshHome, 'codex2dsh')
  return process.env.CODEX2DSH_HOME || join(resolveDshHome(), 'codex2dsh')
}

/** 迁移台账目录路径 */
export function resolveLedgerDir(dshHome) {
  return resolveCodex2dshHome(dshHome)
}

/** MCP 镜像片段默认输出路径 */
export function resolveMcpMirrorPath(outPath, dshHome) {
  return outPath || join(resolveCodex2dshHome(dshHome), 'mcp-mirror.cordis.yml')
}

/** 配置建议片段默认输出路径 */
export function resolveSettingsSuggestPath(outPath, dshHome) {
  return outPath || join(resolveCodex2dshHome(dshHome), 'settings-suggest.yml')
}

/** 解析 dsh-mnemon 全局存储根（storageScope=global → ~/.mnemon） */
export function resolveMnemonRoot(explicit) {
  return explicit || process.env.DSH_MNEMON_HOME || join(homedir(), '.mnemon')
}

/** 解析 .jsonl.zst 会话解压暂存目录（用于喂给暂不支持 .zst 后缀的导入器） */
export function resolveSessionsStagingDir(dshHome) {
  return join(resolveCodex2dshHome(dshHome), 'sessions-staging')
}

/** 安全解析软链/Windows Junction 真实路径（不存在或无权限时返回原路径） */
export function resolveRealPathSafe(targetPath) {
  if (!targetPath || !existsSync(targetPath)) return targetPath
  try {
    return realpathSync(targetPath)
  } catch {
    return targetPath
  }
}
