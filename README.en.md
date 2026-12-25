<div align="center">

<img src="assets/logo.svg?v=1.1.0" width="88" height="88" alt="Codex2DSH Logo" />

# Codex2DSH

### Seamlessly migrate your Codex MCP servers, skills, global instructions, memories & sessions into DeepSeek Harness

**Native DSH 0.3 light & dark UI inside Settings, plus a zero-install standalone workbench (`npx codex2dsh ui`) and full CLI.**<br/>
Read-only sources, dry-run previews, real progress & error diagnostics, and isolated DSH 0.3 Local Bundle MCP mounting — migrate years of Codex configuration in minutes.

<p>
  <a href="https://www.npmjs.com/package/codex2dsh"><img src="https://img.shields.io/npm/v/codex2dsh?style=flat&color=18181b" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/codex2dsh"><img src="https://img.shields.io/npm/dm/codex2dsh?style=flat&color=4176e6" alt="npm downloads" /></a>
  <a href="https://github.com/BigBlueBaby/codex2dsh/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/BigBlueBaby/codex2dsh/ci.yml?label=CI&style=flat" alt="CI status" /></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-2563eb?style=flat" alt="Cross-platform" />
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.19-16a34a?style=flat" alt="Node >= 22.19" />
  <img src="https://img.shields.io/badge/DSH-0.1.x%20~%200.3.x-4176e6?style=flat" alt="DSH compatibility" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/MIT-64748b?style=flat" alt="MIT License" /></a>
</p>

<p>
  <a href="README.md">简体中文</a> ·
  <strong>English</strong> ·
  <a href="#30-second-install">Install</a> ·
  <a href="#highlights">Highlights</a> ·
  <a href="#3-step-workflow">3-Step Workflow</a> ·
  <a href="#cli-reference">CLI</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="https://github.com/BigBlueBaby/codex2dsh/issues">Issues</a>
</p>

<br/>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/overview-dark.png?v=1.1.0" />
  <img src="assets/screenshots/overview-light.png?v=1.1.0" width="900" alt="Codex2DSH Migration Workbench with 6-tile asset KPI bar, real batch progress and persistent diagnostics console" />
</picture>

</div>

---

## Why Codex2DSH?

| Pain point | How Codex2DSH solves it |
| :--- | :--- |
| DSH 0.3 Settings saves overwrite hand-edited `cordis.patch.yml` MCP blocks | **Isolated Local Bundle mounting**: writes `profiles/<p>/local-bundles/codex2dsh-mcp` and registers in `package.json` with automatic `.bak` backup |
| Modern Codex `config.toml` uses HTTP MCP, multiline `args`, `env_vars`, `enabled = false` | **Zero-dep full TOML parser**: maps `stdio` & `streamable-http`, converts `bearer_token_env_var` / `env_http_headers` / `env_vars` to dynamic `!!js` expressions with zero plaintext secrets |
| Codex `0.179+` compresses ~97% of sessions as `.jsonl.zst` | **Native `.jsonl.zst` support**: scans compressed & plain sessions, stages read-only `.jsonl` for `dsh-chat-import`, and extracts first real user questions for title backfill |
| Skills lose `references/`/`assets/` or duplicate into `-codex-2` on re-run | **Binary-safe full asset copy & true idempotency**: target `~/.dsh/skills` (DSH 0.3 priority) or `~/.agents/skills`, auto-fix frontmatter, never duplicate on re-run |
| Batch migration fails silently without showing why | **Per-step results + persistent Diagnostics Console**: never overwrites earlier errors, displays red error callouts, warnings, filters, and one-click **Copy Diagnostic Report** |

---

## 30-Second Install

Requires **Node.js ≥ 22.19** and **DeepSeek Harness `0.1.x`–`0.3.x`**.

### Option 1: One-Line Auto-Detect Install

```bash
npx codex2dsh install
# Auto-detects active ~/.dsh/profiles/* (desktop -> web) and installs codex2dsh
```

### Option 2: Zero-Install Standalone Web Workbench

Launch the full DSH-styled migration UI directly in your browser (great for pre-migration or offline session repair while DSH is closed):

```bash
npx codex2dsh ui
```

### Option 3: Paste into DSH Chat

```text
Install and verify codex2dsh:
1. Verify Node.js >= 22.19 and `dsh` CLI availability.
2. Detect my active DSH profile and run `dsh plugin --profile <profile> add codex2dsh`.
3. Run `npx codex2dsh preview` (read-only) and summarize detected MCP servers, skills, instructions, memories and sessions.
4. Remind me to restart DSH and open Settings → Codex Migration.
```

---

## Highlights

### 1. Native DSH 0.3 Light & Dark UI + Live Progress & Diagnostics

Built with official `--dsw-alias-*` tokens, registering cleanly on DSH 0.3 `settings.section` (with icon), `plugins.bundle.config`, and legacy `settings.plugins.tab`. Every action records duration, items, warnings and errors in a persistent console with one-click diagnostic copy.

### 2. Full MCP Protocol Support + Isolated Local Bundle Mounting

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/mcp-dark.png?v=1.1.0" />
    <img src="assets/screenshots/mcp-light.png?v=1.1.0" width="900" alt="MCP Servers tab showing stdio/streamable-http badges, Local Bundle installer and live YAML preview" />
  </picture>
</p>

### 3. Real Usability Verification (`Verify`), Doctor & Audit Ledger

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/diagnostics-dark.png?v=1.1.0" />
    <img src="assets/screenshots/diagnostics-light.png?v=1.1.0" width="900" alt="Diagnostics & Ledger tab with Verify usability results and copyable diagnostic report" />
  </picture>
</p>

---

## 3-Step Workflow

1. **Open the workbench**: Restart DSH and open **Settings → Codex Migration** (or run `npx codex2dsh ui`).
2. **Preview then Run**: Click **Preview All (Dry-Run)**, refine MCP / Skills checkboxes if desired, and click **Run Selected** (optionally enabling **Install MCP as Local Bundle**).
3. **Verify & Restart**: Run **Verify Usability** to confirm every MCP server, executable, and `AGENTS.md` reference is green, then restart DSH.

---

## CLI Reference

```bash
codex2dsh ui [--port 3456] [--no-open]         # Launch standalone DSH-styled Web UI
codex2dsh install [--profile desktop]          # Auto-detect DSH profile & install plugin
codex2dsh preview                              # Read-only asset scan (incl. .jsonl.zst)
codex2dsh mcp --apply [--mask-secrets]         # Generate MCP mirror YAML
codex2dsh mcp-bundle --profile desktop --apply # Install isolated DSH 0.3 Local Bundle
codex2dsh skills --apply --target dsh          # Migrate skills to ~/.dsh/skills (or agents)
codex2dsh instructions --apply                 # Migrate & adapt $DSH_HOME/AGENTS.md
codex2dsh memory --apply                       # Export memories / memories_v2 / sqlite
codex2dsh memory-import [--preview]            # Import memories into dsh-mnemon
codex2dsh config --apply                       # Generate read-only settings-suggest.yml
codex2dsh sessions --preview                   # Session stats & dsh-chat-import delegation
codex2dsh titles                               # Preview missing session titles
codex2dsh repair-titles --apply                # Repair legacy bad title frames (stop DSH first)
codex2dsh regroup --apply                      # Regroup non-workspace sessions (restart DSH after)
codex2dsh doctor                               # Migration health check
codex2dsh verify                               # Verify MCP mount, executables & AGENTS.md refs
codex2dsh ledger                               # View migration ledger
```

Pass `--json` (or pipe stdout) for machine-readable output. Maintainers can release with one command via npm OIDC Trusted Publishing: `npm run release -- <semver> --push`.

---

## Security & Thanks

- **Read-only sources**: `~/.codex/**` is never modified, moved, or deleted.
- **Credential isolation**: `auth.json` and `chrome-native-hosts*.json` are never read or migrated.
- Thanks to [@Nwflower](https://github.com/Nwflower) (`dsh-chat-import`), [@mbj733](https://github.com/mbj733) (PR #3), [@j422917558](https://github.com/j422917558) (Issue #2), [dsh-mnemon](https://github.com/omdsh-dev/dsh-mnemon), and [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).

MIT — see [LICENSE](LICENSE).
