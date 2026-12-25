// lib/yaml.mjs —— 安全确定性 YAML 渲染器（覆盖本项目全部配置片段输出）
//
// 特性：
//   - renderScalar：严格转义 YAML 保留字、换行符、首字符特殊符号与纯数字/布尔歧义；
//   - renderJsExpr：输出 DSH Cordis 支持的 `!!js "..."` 动态表达式；
//   - renderYaml：支持注释、嵌套对象、空对象 `{}`、空数组 `[]` 与数组内嵌套对象。

const YAML_RESERVED = new Set([
  'true', 'false', 'null', 'yes', 'no', 'on', 'off', '~', '.inf', '-.inf', '.nan',
])

const YAML_SAFE_BARE = /^[A-Za-z0-9_./:${}@,-]+$/
const YAML_LEADING_UNSAFE = /^[@`!%&*?,[\]{}|>'"#%:]|^-$/
const YAML_NUMBER_LIKE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/

/** 标量渲染：安全裸值原样输出，含换行/单引号用 JSON 双引号，其余加单引号 */
export function renderScalar(value) {
  if (value && typeof value === 'object' && typeof value.__jsExpr === 'string') {
    return `!!js ${JSON.stringify(value.__jsExpr)}`
  }
  const s = String(value)
  if (s.includes('\n') || s.includes('\r') || s.includes('\t')) {
    return JSON.stringify(s)
  }
  const lower = s.toLowerCase()
  if (
    s !== '' &&
    YAML_SAFE_BARE.test(s) &&
    !YAML_RESERVED.has(lower) &&
    !YAML_LEADING_UNSAFE.test(s) &&
    !YAML_NUMBER_LIKE.test(s) &&
    !s.includes(': ') &&
    !s.endsWith(':')
  ) {
    return s
  }
  if (s.includes("'")) return JSON.stringify(s)
  return `'${s}'`
}

/** 构造 !!js 动态表达式标记对象 */
export function jsExpr(expr) {
  return { __jsExpr: String(expr) }
}

/** 递归渲染数组项 */
function renderArrayLines(arr, depth, indentUnit, out) {
  const pad = indentUnit.repeat(depth)
  for (const item of arr) {
    if (item !== null && typeof item === 'object' && !Array.isArray(item) && typeof item.__jsExpr !== 'string') {
      const entries = Object.entries(item).filter(([, v]) => v !== undefined)
      if (entries.length === 0) {
        out.push(pad + '- {}')
        continue
      }
      const [[firstKey, firstVal], ...rest] = entries
      if (firstVal !== null && typeof firstVal === 'object' && typeof firstVal.__jsExpr !== 'string') {
        out.push(pad + `- ${firstKey}:`)
        if (Array.isArray(firstVal)) {
          if (firstVal.length === 0) out[out.length - 1] += ' []'
          else renderArrayLines(firstVal, depth + 2, indentUnit, out)
        } else {
          const innerEntries = Object.entries(firstVal).filter(([, v]) => v !== undefined)
          if (innerEntries.length === 0) out[out.length - 1] += ' {}'
          else renderObjectBody(innerEntries, depth + 2, indentUnit, out)
        }
      } else {
        out.push(pad + `- ${firstKey}: ${renderScalar(firstVal)}`)
      }
      if (rest.length > 0) {
        renderObjectBody(rest, depth + 1, indentUnit, out)
      }
    } else if (Array.isArray(item)) {
      if (item.length === 0) out.push(pad + '- []')
      else {
        out.push(pad + '-')
        renderArrayLines(item, depth + 1, indentUnit, out)
      }
    } else {
      out.push(pad + `- ${renderScalar(item)}`)
    }
  }
}

/** 渲染对象键值体 */
function renderObjectBody(entries, depth, indentUnit, out) {
  const pad = indentUnit.repeat(depth)
  for (const [k, v] of entries) {
    if (v === undefined) continue
    if (v === null) {
      out.push(pad + `${k}: null`)
      continue
    }
    if (typeof v === 'object' && typeof v.__jsExpr === 'string') {
      out.push(pad + `${k}: ${renderScalar(v)}`)
      continue
    }
    if (Array.isArray(v)) {
      if (v.length === 0) {
        out.push(pad + `${k}: []`)
      } else {
        out.push(pad + `${k}:`)
        renderArrayLines(v, depth + 1, indentUnit, out)
      }
      continue
    }
    if (typeof v === 'object') {
      renderObjectLines(k, v, depth, indentUnit, out)
      continue
    }
    out.push(pad + `${k}: ${renderScalar(v)}`)
  }
}

/** 渲染对象条目（value 为纯对象时递归，空对象输出 `{}`） */
function renderObjectLines(key, value, depth, indentUnit, out) {
  const pad = indentUnit.repeat(depth)
  const entries = Object.entries(value).filter(([, v]) => v !== undefined)
  if (entries.length === 0) {
    out.push(pad + `${key}: {}`)
    return
  }
  out.push(pad + `${key}:`)
  renderObjectBody(entries, depth + 1, indentUnit, out)
}

/**
 * 渲染 YAML 文本。
 * @param {Array} entries 顶层条目数组，每项 [key, value, depth?]
 * @param {object} [opts] { indent?: string }
 */
export function renderYaml(entries, opts = {}) {
  const indentUnit = opts.indent ?? '  '
  const out = []
  for (const entry of entries) {
    const [key, value, depth = 0] = entry
    const pad = indentUnit.repeat(depth)
    if (key.startsWith('#')) {
      out.push(pad + key)
      continue
    }
    if (value === null || value === undefined) {
      out.push(pad + `${key}:`)
      continue
    }
    if (typeof value === 'object' && typeof value.__jsExpr === 'string') {
      out.push(pad + `${key}: ${renderScalar(value)}`)
      continue
    }
    if (Array.isArray(value)) {
      if (value.length === 0) {
        out.push(pad + `${key}: []`)
        continue
      }
      out.push(pad + `${key}:`)
      renderArrayLines(value, depth + 1, indentUnit, out)
      continue
    }
    if (typeof value === 'object') {
      renderObjectLines(key, value, depth, indentUnit, out)
      continue
    }
    out.push(pad + `${key}: ${renderScalar(value)}`)
  }
  return out.join('\n') + '\n'
}
