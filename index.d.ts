// index.d.ts —— codex2dsh v1.0.0 类型面（与 lib/tools.mjs 全部 14 个工具完整同步）

export declare const name: string
export declare const inject: string[]

export interface HostContext {
  tools: { register(tool: unknown): unknown }
  get?(name: string): unknown
  inject?(deps: string[], callback?: (ctx: Record<string, unknown>) => void): unknown
  effect?(fn: () => (() => void) | void): unknown
}

export declare function apply(ctx: HostContext): void

export interface CommonOptions {
  /** dry-run 别名：只预览不落盘 */
  preview?: boolean
  dryRun?: boolean
  /** Codex 配置根（默认 ~/.codex，可用环境变量 CODEX_HOME 覆盖） */
  codexHome?: string
  /** DSH 数据根（默认 ~/.dsh，可用环境变量 DSH_HOME 覆盖） */
  dshHome?: string
  /** 源文件期望 SHA-256（小写 hex）；不匹配则失败且不落盘 */
  expectedHash?: string
}

export interface MigrateMcpOptions extends CommonOptions {
  /** true 时写盘生成 mcp-mirror.cordis.yml；缺省 false = 预览 */
  apply?: boolean
  /** 镜像文件输出路径（默认 $DSH_HOME/codex2dsh/mcp-mirror.cordis.yml） */
  outPath?: string
  /** 排除 Codex 运行时服务器（默认 true） */
  excludeRuntime?: boolean
  /** 排除 enabled=false 的已禁用服务器（默认 true） */
  excludeDisabled?: boolean
  /** 目标文件已存在且内容不同时强制覆盖（默认 false） */
  force?: boolean
  /** true 时敏感值脱敏为 ****（默认 false = 原样迁移） */
  maskSecrets?: boolean
  /** 只迁移这些服务器（精确名；空数组 [] = 不选任何项） */
  include?: string[]
  /** 排除这些服务器（支持 * 前缀通配） */
  exclude?: string[]
  /** 随迁本地工具目录并重写路径（默认 true） */
  migrateTools?: boolean
  /** 本地工具目录目标根（默认 $DSH_HOME/codex2dsh/tools） */
  toolsTarget?: string
  /** apply 时同步安装为独立 local-bundle 到指定 profile */
  installBundle?: boolean
  /** 目标 DSH profile 名称（如 desktop） */
  profile?: string
  /** local-bundle 名称（默认 codex2dsh-mcp） */
  bundleName?: string
}

export interface InstallMcpBundleOptions {
  apply?: boolean
  profile?: string
  bundleName?: string
  mirrorPath?: string
  dshHome?: string
  force?: boolean
}

export interface MigrateSkillsOptions extends CommonOptions {
  apply?: boolean
  /** 跨代理技能落盘根（<agentsHome>/skills，默认 ~/.agents） */
  agentsHome?: string
  /** 落盘目标：dsh（~/.dsh/skills，DSH 0.3 优先）或 agents（~/.agents/skills） */
  skillsTarget?: 'dsh' | 'agents'
  /** 缺 frontmatter 时用目录名/首段自动补全（默认 false） */
  fixFrontmatter?: boolean
  force?: boolean
  include?: string[]
  exclude?: string[]
}

export interface MigrateInstructionsOptions extends CommonOptions {
  apply?: boolean
  force?: boolean
}

export interface MigrateMemoryOptions extends CommonOptions {
  apply?: boolean
  /** 记忆资产输出目录（默认 $DSH_HOME/memories/codex） */
  outDir?: string
  force?: boolean
}

export interface ImportMemoryOptions {
  codexHome?: string
  mnemonRoot?: string
  dryRun?: boolean
  force?: boolean
}

export interface MigrateConfigOptions extends CommonOptions {
  apply?: boolean
  /** 建议片段输出路径（默认 $DSH_HOME/codex2dsh/settings-suggest.yml） */
  outPath?: string
  force?: boolean
}

export interface MigrateSessionsOptions extends CommonOptions {
  preview?: boolean
  budget?: number
  restamp?: boolean
  /** 自动将 .jsonl.zst 增量解压到暂存目录后导入 */
  stageZst?: boolean
}

export interface FixTitlesOptions extends CommonOptions {
  apply?: boolean
  sessionIds?: string[]
}

export interface RegroupSessionsOptions extends CommonOptions {
  apply?: boolean
  regroupDir?: string
}

export interface ReportItem {
  kind: 'mcp' | 'skill' | 'tool' | 'instruction' | 'memory' | 'config' | 'session' | 'secret' | 'other'
  name: string
  status: 'migrated' | 'generated' | 'skipped' | 'invalid' | 'previewed' | 'delegated'
  target?: string
  note?: string
  secretsMasked?: number
}

export interface Report {
  ok: boolean
  previewed: boolean
  summary: {
    migrated: number
    skipped: number
    invalid: number
    previewed: boolean
    warnings: number
  }
  items: ReportItem[]
  warnings: string[]
  error?: string
  nextSteps?: string[]
  yamlPreview?: string
  textPreview?: string
  ledgerPath?: string
}

export interface ToolSurface {
  migrate_codex_preview(options?: CommonOptions): Promise<Report>
  migrate_codex_mcp(options?: MigrateMcpOptions): Promise<Report>
  codex2dsh_install_mcp_bundle(options?: InstallMcpBundleOptions): Promise<Report>
  migrate_codex_skills(options?: MigrateSkillsOptions): Promise<Report>
  migrate_codex_instructions(options?: MigrateInstructionsOptions): Promise<Report>
  migrate_codex_memory(options?: MigrateMemoryOptions): Promise<Report>
  codex2dsh_import_memory(options?: ImportMemoryOptions): Promise<Report>
  migrate_codex_config(options?: MigrateConfigOptions): Promise<Report>
  migrate_codex_sessions(options?: MigrateSessionsOptions): Promise<Report>
  codex2dsh_fix_titles(options?: FixTitlesOptions): Promise<Report>
  codex2dsh_regroup_sessions(options?: RegroupSessionsOptions): Promise<Report>
  codex2dsh_verify(options?: CommonOptions): Promise<Report>
  codex2dsh_doctor(options?: CommonOptions): Promise<Report>
  codex2dsh_ledger(): Promise<{ ok: boolean; entries: unknown[]; total: number; ledgerPath: string; error?: string }>
}
