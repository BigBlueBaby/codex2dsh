// lib/config.mjs —— Codex config.toml 完整轻量解析器（零外部依赖）
//
// 兼容 Codex CLI / Desktop（含 0.179.0+ 新字段）：
//   顶层：model / model_provider / model_reasoning_effort / service_tier /
//         approval_policy / sandbox_mode / disable_response_storage
//   节：  [mcp_servers.<name>]（enabled/type/command/args/cwd/env/url/
//         bearer_token_env_var/http_headers/env_http_headers/http_headers_helper/
//         startup_timeout_sec/tool_timeout_sec/enabled_tools/disabled_tools/required）
//         [mcp_servers.<name>.env] / [mcp_servers.<name>.http_headers] /
//         [mcp_servers.<name>.env_http_headers] / [mcp_servers.<name>.tools.*]
//         [model_providers.<name>]（name/base_url/wire_api/...）
//         [projects.<path>]（trust_level）
//         [[skills.config]]（path/enabled）
//         [features] / [memories] / [windows]
// 语法：注释（#）、双引号转义字符串、单引号字面字符串、多行数组、多行内联表、
//       引号内逗号与方括号、乱序子节。

/** 去除引号并处理双引号内的 TOML 基本转义（单引号字面串不转义） */
export function unquote(s) {
  const t = String(s ?? '').trim()
  if (t.length >= 2 && t.startsWith("'") && t.endsWith("'")) {
    return t.slice(1, -1)
  }
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    const inner = t.slice(1, -1)
    let out = ''
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i]
      if (ch === '\\' && i + 1 < inner.length) {
        const next = inner[++i]
        if (next === 'n') out += '\n'
        else if (next === 'r') out += '\r'
        else if (next === 't') out += '\t'
        else if (next === '"') out += '"'
        else if (next === '\\') out += '\\'
        else if (next === 'b') out += '\b'
        else if (next === 'f') out += '\f'
        else out += '\\' + next
      } else {
        out += ch
      }
    }
    return out
  }
  return t
}

/** 剥离引号外的行内注释（正确处理双引号反斜杠转义） */
function stripInlineComment(line) {
  let out = ''
  let quote = null
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quote) {
      out += ch
      if (quote === '"' && ch === '\\' && i + 1 < line.length) {
        out += line[++i]
        continue
      }
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
      out += ch
    } else if (ch === '#') {
      break
    } else {
      out += ch
    }
  }
  return out
}

/** 统计引号外括号净深度差（用于识别跨多行数组/内联表） */
function bracketDelta(text, openCh, closeCh) {
  let delta = 0
  let quote = null
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (quote === '"' && ch === '\\' && i + 1 < text.length) {
        i++
        continue
      }
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === openCh) {
      delta++
    } else if (ch === closeCh) {
      delta--
    }
  }
  return delta
}

/** 引号与嵌套括号感知的顶层逗号分割 */
function splitTopLevelCommas(inner) {
  const parts = []
  let cur = ''
  let quote = null
  let sqDepth = 0
  let curlyDepth = 0
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (quote) {
      cur += ch
      if (quote === '"' && ch === '\\' && i + 1 < inner.length) {
        cur += inner[++i]
        continue
      }
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
    } else if (ch === '[') {
      sqDepth++
      cur += ch
    } else if (ch === ']') {
      sqDepth = Math.max(0, sqDepth - 1)
      cur += ch
    } else if (ch === '{') {
      curlyDepth++
      cur += ch
    } else if (ch === '}') {
      curlyDepth = Math.max(0, curlyDepth - 1)
      cur += ch
    } else if (ch === ',' && sqDepth === 0 && curlyDepth === 0) {
      if (cur.trim()) parts.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  if (cur.trim()) parts.push(cur.trim())
  return parts
}

/** 解析 TOML 数组字符串：["a", 'b', "c, d"]；非数组形态返回 null */
export function parseTomlArray(text) {
  const t = String(text ?? '').trim()
  if (!t.startsWith('[') || !t.endsWith(']')) return null
  const inner = t.slice(1, -1)
  return splitTopLevelCommas(inner).map((item) => unquote(item))
}

/** 解析内联表字符串：{ KEY = "value,1", PATH = '...' }；非表形态返回 null */
export function parseInlineTable(text) {
  const t = String(text ?? '').trim()
  if (!t.startsWith('{') || !t.endsWith('}')) return null
  const inner = t.slice(1, -1)
  const out = {}
  for (const pair of splitTopLevelCommas(inner)) {
    const kv = parseKeyValue(pair)
    if (!kv || !kv.key) continue
    out[unquote(kv.key)] = unquote(kv.raw)
  }
  return out
}

/** 剥离行内注释（引号外）并拆键值；无等号返回 null */
function parseKeyValue(line) {
  const cleaned = stripInlineComment(line)
  let eq = -1
  let quote = null
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i]
    if (quote) {
      if (quote === '"' && ch === '\\' && i + 1 < cleaned.length) {
        i++
        continue
      }
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '=') {
      eq = i
      break
    }
  }
  if (eq <= 0) return null
  return { key: cleaned.slice(0, eq).trim(), raw: cleaned.slice(eq + 1).trim() }
}

/** 解析结构化值（数组 / 内联表），都不是返回 null */
function parseStructured(raw) {
  if (raw.startsWith('[') && raw.endsWith(']')) return parseTomlArray(raw)
  if (raw.startsWith('{') && raw.endsWith('}')) return parseInlineTable(raw)
  return null
}

/** 引号感知的节头解析：区分 [a.b] 与 [[a.b]]，支持引号内包含方括号 */
function parseSectionHeader(line) {
  const cleaned = stripInlineComment(line).trim()
  if (!cleaned.startsWith('[')) return null
  const isArrayTable = cleaned.startsWith('[[') && cleaned.endsWith(']]')
  if (isArrayTable) {
    return { isArray: true, body: cleaned.slice(2, -2).trim() }
  }
  if (cleaned.endsWith(']')) {
    return { isArray: false, body: cleaned.slice(1, -1).trim() }
  }
  return null
}

/** 引号感知的节路径分割：['a', "b.c", 'd'] → ['a', 'b.c', 'd']（点号在引号内不分割） */
function splitSectionPath(sec) {
  const parts = []
  let cur = ''
  let quote = null
  for (let i = 0; i < sec.length; i++) {
    const ch = sec[i]
    if (quote) {
      cur += ch
      if (quote === '"' && ch === '\\' && i + 1 < sec.length) {
        cur += sec[++i]
        continue
      }
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
    } else if (ch === '.') {
      parts.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  if (cur) parts.push(cur)
  return parts.map((p) => unquote(p))
}

/** 解析布尔字面量 */
function parseBool(raw, fallback = null) {
  const v = String(raw ?? '').trim().toLowerCase()
  if (v === 'true') return true
  if (v === 'false') return false
  return fallback
}

/** 创建默认 MCP 服务器结构 */
function createDefaultServer() {
  return {
    type: 'stdio',
    enabled: true,
    command: '',
    args: [],
    env: {},
    startupTimeoutSec: null,
  }
}

/**
 * 解析 config.toml 文本为结构化对象。
 * @param {string} tomlText
 * @returns {{ config: object, partial: string[], errors: string[] }}
 */
export function parseCodexConfig(tomlText) {
  const config = {
    mcpServers: {},
    modelProviders: {},
    projects: {},
    features: {},
    memories: {},
    windows: {},
    skillsConfig: [],
  }
  const partial = []
  const errors = []
  let topLevel = true
  let section = null
  let mcpSubTable = null // 'env' | 'http_headers' | 'env_http_headers' | 'tools' | null
  let currentSkillConfig = null

  const ensureServer = (name) => {
    if (!name) return null
    if (!config.mcpServers[name]) config.mcpServers[name] = createDefaultServer()
    return config.mcpServers[name]
  }

  const ensureSection = () => {
    if (!section) return null
    if (section[0] === 'mcp_servers') {
      const server = ensureServer(section[1])
      if (!server) return null
      return { type: 'server', server }
    }
    if (section[0] === 'model_providers') {
      const name = section[1]
      if (!name) return null
      if (!config.modelProviders[name]) config.modelProviders[name] = {}
      return { type: 'provider', table: config.modelProviders[name] }
    }
    if (section[0] === 'projects') {
      const path = section[1]
      if (!path) return null
      if (!config.projects[path]) config.projects[path] = {}
      return { type: 'project', table: config.projects[path] }
    }
    if (section[0] === 'features') return { type: 'plain', table: config.features }
    if (section[0] === 'memories') return { type: 'plain', table: config.memories }
    if (section[0] === 'windows') return { type: 'plain', table: config.windows }
    return null
  }

  const allLines = String(tomlText ?? '').split(/\r?\n/)
  for (let li = 0; li < allLines.length; li++) {
    let line = stripInlineComment(allLines[li]).trim()
    if (!line) continue

    // 合并跨多行数组（key = [ ... ]）与跨多行内联表（key = { ... }）
    const eqIdx = line.indexOf('=')
    if (eqIdx > 0 && !line.startsWith('[')) {
      const rhs = line.slice(eqIdx + 1).trim()
      if (rhs.startsWith('[') && bracketDelta(rhs, '[', ']') > 0) {
        let depth = bracketDelta(rhs, '[', ']')
        const parts = [line]
        while (li + 1 < allLines.length && depth > 0) {
          const nextClean = stripInlineComment(allLines[++li]).trim()
          if (!nextClean) continue
          parts.push(nextClean)
          depth += bracketDelta(nextClean, '[', ']')
        }
        line = parts.join(' ')
      } else if (rhs.startsWith('{') && bracketDelta(rhs, '{', '}') > 0) {
        let depth = bracketDelta(rhs, '{', '}')
        const parts = [line]
        while (li + 1 < allLines.length && depth > 0) {
          const nextClean = stripInlineComment(allLines[++li]).trim()
          if (!nextClean) continue
          parts.push(nextClean)
          depth += bracketDelta(nextClean, '{', '}')
        }
        line = parts.join(' ')
      }
    }

    const secHeader = parseSectionHeader(line)
    if (secHeader) {
      const path = splitSectionPath(secHeader.body)
      section = path
      topLevel = false
      currentSkillConfig = null
      mcpSubTable = null

      if (secHeader.isArray && path.length === 2 && path[0] === 'skills' && path[1] === 'config') {
        currentSkillConfig = {}
        config.skillsConfig.push(currentSkillConfig)
        continue
      }

      if (path[0] === 'mcp_servers' && path.length >= 3 && path[1]) {
        ensureServer(path[1])
        if (path[2] === 'env') mcpSubTable = 'env'
        else if (path[2] === 'http_headers') mcpSubTable = 'http_headers'
        else if (path[2] === 'env_http_headers') mcpSubTable = 'env_http_headers'
        else if (path[2] === 'tools') mcpSubTable = 'tools'
        continue
      }

      const target = ensureSection()
      if (!target) {
        if (!config._otherSections) config._otherSections = []
        const key = path.join('.')
        if (!config._otherSections.includes(key)) config._otherSections.push(key)
      }
      continue
    }

    const kv = parseKeyValue(line)
    if (!kv || !kv.key) continue
    const key = unquote(kv.key)

    if (topLevel) {
      if (key === 'model') config.model = unquote(kv.raw)
      else if (key === 'model_provider') config.modelProvider = unquote(kv.raw)
      else if (key === 'model_reasoning_effort') config.modelReasoningEffort = unquote(kv.raw)
      else if (key === 'service_tier') config.serviceTier = unquote(kv.raw)
      else if (key === 'approval_policy') config.approvalPolicy = unquote(kv.raw)
      else if (key === 'sandbox_mode') config.sandboxMode = unquote(kv.raw)
      else if (key === 'disable_response_storage') config.disableResponseStorage = kv.raw === 'true'
      continue
    }

    if (currentSkillConfig) {
      if (key === 'enabled') currentSkillConfig.enabled = parseBool(kv.raw, true)
      else currentSkillConfig[key] = unquote(kv.raw)
      continue
    }

    // MCP 子节：支持 env / http_headers / env_http_headers / tools.*（即使出现在主节之前）
    if (mcpSubTable && section && section[0] === 'mcp_servers') {
      const server = ensureServer(section[1])
      if (!server) continue
      if (mcpSubTable === 'env') {
        server.env[key] = unquote(kv.raw)
      } else if (mcpSubTable === 'http_headers') {
        if (!server.httpHeaders) server.httpHeaders = {}
        server.httpHeaders[key] = unquote(kv.raw)
      } else if (mcpSubTable === 'env_http_headers') {
        if (!server.envHttpHeaders) server.envHttpHeaders = {}
        server.envHttpHeaders[key] = unquote(kv.raw)
      } else if (mcpSubTable === 'tools') {
        // [mcp_servers.<name>.tools.<toolName>] 仅记录元数据，不标 partial
        if (!server.toolsConfig) server.toolsConfig = {}
        const toolName = section.slice(3).join('.') || '_default'
        if (!server.toolsConfig[toolName]) server.toolsConfig[toolName] = {}
        server.toolsConfig[toolName][key] = unquote(kv.raw)
      }
      continue
    }

    const target = ensureSection()
    if (!target) continue

    if (target.type === 'server') {
      const server = target.server
      if (key === 'type') {
        server.type = unquote(kv.raw)
      } else if (key === 'enabled') {
        server.enabled = parseBool(kv.raw, true)
      } else if (key === 'required') {
        server.required = parseBool(kv.raw, false)
      } else if (key === 'command') {
        server.command = unquote(kv.raw)
      } else if (key === 'cwd') {
        server.cwd = unquote(kv.raw)
      } else if (key === 'url') {
        server.url = unquote(kv.raw)
      } else if (key === 'bearer_token_env_var') {
        server.bearerTokenEnvVar = unquote(kv.raw)
      } else if (key === 'http_headers_helper') {
        const arr = parseStructured(kv.raw)
        server.httpHeadersHelper = Array.isArray(arr) ? arr.map(String) : unquote(kv.raw)
      } else if (key === 'args') {
        const arr = parseStructured(kv.raw)
        if (Array.isArray(arr)) {
          server.args = arr.map((v) => String(v))
        } else {
          server._partial = [...(server._partial ?? []), 'args']
          partial.push(`mcp_servers.${section[1]}.args`)
        }
      } else if (key === 'enabled_tools' || key === 'disabled_tools' || key === 'env_vars') {
        const arr = parseStructured(kv.raw)
        if (Array.isArray(arr)) {
          const prop = key === 'enabled_tools' ? 'enabledTools' : key === 'disabled_tools' ? 'disabledTools' : 'envVars'
          server[prop] = arr.map(String)
        } else {
          server._partial = [...(server._partial ?? []), key]
          partial.push(`mcp_servers.${section[1]}.${key}`)
        }
      } else if (key === 'env') {
        const table = parseStructured(kv.raw)
        if (table && !Array.isArray(table)) {
          server.env = { ...(server.env ?? {}) }
          for (const [k, v] of Object.entries(table)) server.env[k] = String(v)
        } else {
          server._partial = [...(server._partial ?? []), 'env']
          partial.push(`mcp_servers.${section[1]}.env`)
        }
      } else if (key === 'http_headers') {
        const headers = parseStructured(kv.raw)
        if (headers && !Array.isArray(headers)) {
          server.httpHeaders = { ...(server.httpHeaders ?? {}) }
          for (const [k, v] of Object.entries(headers)) server.httpHeaders[k] = String(v)
        } else {
          server._partial = [...(server._partial ?? []), 'http_headers']
          partial.push(`mcp_servers.${section[1]}.http_headers`)
        }
      } else if (key === 'env_http_headers') {
        const headers = parseStructured(kv.raw)
        if (headers && !Array.isArray(headers)) {
          server.envHttpHeaders = { ...(server.envHttpHeaders ?? {}) }
          for (const [k, v] of Object.entries(headers)) server.envHttpHeaders[k] = String(v)
        } else {
          server._partial = [...(server._partial ?? []), 'env_http_headers']
          partial.push(`mcp_servers.${section[1]}.env_http_headers`)
        }
      } else if (key === 'startup_timeout_sec') {
        const n = Number(kv.raw)
        server.startupTimeoutSec = Number.isFinite(n) ? n : null
      } else if (key === 'tool_timeout_sec') {
        const n = Number(kv.raw)
        server.toolTimeoutSec = Number.isFinite(n) ? n : null
      } else {
        server._partial = [...(server._partial ?? []), key]
        partial.push(`mcp_servers.${section[1]}.${key}`)
      }
      continue
    }

    if (target.type === 'provider') {
      target.table[key] = unquote(kv.raw)
      continue
    }
    if (target.type === 'project') {
      target.table[key === 'trust_level' ? 'trustLevel' : key] = unquote(kv.raw)
      continue
    }
    if (target.type === 'plain') {
      target.table[key] = unquote(kv.raw)
      continue
    }
  }

  return { config, partial, errors }
}
