// lib/report.mjs —— 统一报告结构 / 密钥脱敏 / 文件指纹
//
// 统一报告新增 error / invalid 统计 / durationMs / nextSteps 字段，
// 让前端面板、CLI 和 Agent 工具都能稳定展示详细输出、提醒与失败原因。

import { createHash } from 'node:crypto'

/** 计算文件/文本 SHA-256（小写 hex）；入参 Buffer 或 string */
export function sha256(input) {
  return createHash('sha256').update(input).digest('hex')
}

// 触发词：键名/参数旗标中命中即视为敏感（大小写不敏感）
const SECRET_KEY_RE =
  /(?:^|[^a-z0-9])?(?:password|passwd|pwd|token|secret|api[_-]?key|bearer|credential|authorization|cookie)(?:$|[^a-z0-9])/i

// 值形态：flag 后跟值（--flag=value / --flag value / KEY=value）
const FLAG_EQ_RE = /^(--?[a-z0-9-]+=)(.*)$/i
const FLAG_SPACE_RE = /^(--?[a-z0-9-]+)\s+(\S+.*)$/i
const ENV_EQ_RE = /^([A-Z][A-Z0-9_]*)=(\S+.*)$/

/**
 * 判断某「键」是否敏感（键名命中触发词）。
 * @param {string} key
 * @returns {boolean}
 */
export function isSecretKey(key) {
  return SECRET_KEY_RE.test(String(key ?? ''))
}

/**
 * 判断某「值」是否为可原样保留的非秘密（变量引用/占位符/空）。
 * @param {string} value
 * @returns {boolean} true = 无需脱敏
 */
function isSafeValue(value) {
  const v = String(value ?? '').trim()
  if (v === '' || v === '****') return true
  if (v.startsWith('${') && v.endsWith('}')) return true
  if (/^[A-Z][A-Z0-9_]{2,}$/.test(v)) return true
  return false
}

/** 把单个敏感值替换为掩码 */
export function maskValue(value) {
  return isSafeValue(value) ? String(value) : '****'
}

/**
 * 对参数数组做逐元素脱敏。
 * @param {string[]} args
 * @param {object} [opts] { mask?: boolean } 默认 true（脱敏）；false = 原样迁移（仅计数）
 * @returns {{ args: string[], maskedCount: number }}
 */
export function maskArgs(args, opts = {}) {
  const mask = opts.mask !== false
  let maskedCount = 0
  const out = []
  const list = Array.isArray(args) ? args.map(String) : []
  for (let i = 0; i < list.length; i++) {
    const item = list[i]
    const eq = FLAG_EQ_RE.exec(item)
    if (eq && isSecretKey(eq[1])) {
      if (!isSafeValue(eq[2])) maskedCount++
      out.push(eq[1] + (mask ? maskValue(eq[2]) : eq[2]))
      continue
    }
    const sp = FLAG_SPACE_RE.exec(item)
    if (sp && isSecretKey(sp[1]) && list[i + 1] !== undefined) {
      const next = list[i + 1]
      if (!isSafeValue(next)) maskedCount++
      out.push(item, mask ? maskValue(next) : next)
      i++
      continue
    }
    const bare = /^--?[a-z0-9-]+$/i.exec(item)
    if (bare && isSecretKey(item) && list[i + 1] !== undefined) {
      const next = list[i + 1]
      if (!isSafeValue(next)) maskedCount++
      out.push(item, mask ? maskValue(next) : next)
      i++
      continue
    }
    const env = ENV_EQ_RE.exec(item)
    if (env && isSecretKey(env[1])) {
      if (!isSafeValue(env[2])) maskedCount++
      out.push(env[1] + '=' + (mask ? maskValue(env[2]) : env[2]))
      continue
    }
    out.push(item)
  }
  return { args: out, maskedCount }
}

/**
 * 对环境变量表做脱敏：键名敏感的值替换为 ****。
 * @param {Record<string, string>} env
 * @param {object} [opts] { mask?: boolean } 默认 true（脱敏）；false = 原样保留（仅计数）
 * @returns {{ env: Record<string, string>, maskedCount: number }}
 */
export function maskEnv(env, opts = {}) {
  const mask = opts.mask !== false
  let maskedCount = 0
  const out = {}
  for (const [k, v] of Object.entries(env ?? {})) {
    if (isSecretKey(k)) {
      if (!isSafeValue(v)) maskedCount++
      out[k] = mask ? maskValue(v) : v
    } else {
      out[k] = v
    }
  }
  return { env: out, maskedCount }
}

/** 构造统一报告壳（items/warnings/error/nextSteps 由调用方填充） */
export function makeReport(overrides = {}) {
  const items = overrides.items ?? []
  const warnings = overrides.warnings ?? []
  const invalidCount = items.filter((i) => i.status === 'invalid').length
  const summary = {
    migrated: items.filter((i) => i.status === 'migrated' || i.status === 'generated' || i.status === 'delegated').length,
    skipped: items.filter((i) => i.status === 'skipped').length,
    invalid: invalidCount,
    previewed: overrides.previewed ?? false,
    warnings: warnings.length,
  }
  const ok = overrides.ok !== false
  const error = overrides.error ?? (!ok && warnings.length > 0 ? warnings[0] : undefined)
  return {
    ok,
    previewed: overrides.previewed ?? false,
    summary,
    items,
    warnings,
    ...(error ? { error } : {}),
    ...(overrides.nextSteps && overrides.nextSteps.length ? { nextSteps: overrides.nextSteps } : {}),
    ...(overrides.yamlPreview ? { yamlPreview: overrides.yamlPreview } : {}),
    ...(overrides.textPreview ? { textPreview: overrides.textPreview } : {}),
    ...(overrides.ledgerPath ? { ledgerPath: overrides.ledgerPath } : {}),
  }
}
