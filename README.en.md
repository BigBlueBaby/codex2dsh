<div align="center">

# 🔁 Codex2DSH v1.0

**Safely migrate your Codex (OpenAI Codex CLI / Desktop) MCP servers, skills, global instructions, memories, sessions & config into DeepSeek Harness (DSH) — native DSH UI, standalone web workbench (`codex2dsh ui`), and full CLI.**

[![npm version](https://img.shields.io/npm/v/codex2dsh?style=for-the-badge&logo=npm&logoColor=white)](https://www.npmjs.com/package/codex2dsh)
[![npm downloads](https://img.shields.io/npm/dm/codex2dsh?style=for-the-badge&logo=npm&logoColor=white)](https://www.npmjs.com/package/codex2dsh)
[![CI](https://img.shields.io/github/actions/workflow/status/BigBlueBaby/codex2dsh/ci.yml?style=for-the-badge&logo=githubactions&logoColor=white)](https://github.com/BigBlueBaby/codex2dsh/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](LICENSE)
[![Node.js >= 22.19](https://img.shields.io/badge/Node.js-%3E%3D22.19-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](package.json)

[简体中文](README.md) · **English**

</div>

> **One-liner**: Your Codex setup is an asset, not lock-in. `codex2dsh v1.0` supports **Codex `0.179+`** (`.jsonl.zst` compressed sessions, HTTP MCP, `env_vars`, `memories_v2`) and **DSH `0.3.x`** (`settings.section`, isolated `local-bundles` MCP mounting, `~/.dsh/skills`, session v4 format) with **read-only sources, dry-run previews, live progress, and copyable error diagnostics**.

## 🚀 Quick Start

### Option 1: Install as a DSH Plugin (Recommended)

```bash
dsh plugin --profile desktop add codex2dsh
# or for web/CLI profile:
dsh plugin --profile web add codex2dsh
```

Restart DSH and open **Settings → Codex Migration** (also available under **Settings → Plugins → codex2dsh** and legacy `0.1.x` tabs).

### Option 2: Run the Standalone Local Web Workbench

```bash
npx codex2dsh ui
# Opens http://127.0.0.1:3456 (supports --port, --codex-home, --dsh-home)
```

Runs the exact same DSH-styled migration UI with live light/dark & bilingual toggles — zero external dependencies, ideal for pre-migration or offline session maintenance.

## ✨ What's New in v1.0

- **Rebuilt DSH-Native UI**: Uses official `--dsw-alias-*` design tokens with automatic light/dark theming, 6-tile asset KPI overview, real batch progress bar, inline confirmations, YAML/text previews, and a persistent **Execution Output & Diagnostics Console** with filterable items, red error callouts, and one-click **Copy Diagnostic Report**.
- **Full Codex `0.179+` Support**: Multiline TOML arrays & inline tables, `enabled = false` skipping, HTTP MCP (`url`, `bearer_token_env_var`, `http_headers`, `env_http_headers`, `env_vars` → dynamic `!!js` expressions), recursive `.jsonl` + `.jsonl.zst` session scanning & read-only staging, and `memories/` + `memories_v2/`.
- **DSH `0.3.x` Native Integration**:
  - One-click **Local Bundle** MCP installation (`profiles/<profile>/local-bundles/codex2dsh-mcp` + automatic `package.json.codex2dsh.bak` backup) so Settings saves never overwrite your MCP servers.
  - Skills target choice (`~/.dsh/skills` rank-400 priority or `~/.agents/skills` shared) with full binary-safe asset copying (`scripts/`, `references/`, `assets/`) and truly idempotent conflict disambiguation.
  - DSH v4 session support (`session(.vN).jsonl(.zstd)?`), atomic `header.cwd` rewrite, cross-device safe regrouping with rollback, and `/codex2dsh` slash command.

## ⌨️ CLI Commands

```bash
codex2dsh ui [--port 3456]                     # Launch standalone DSH-styled Web UI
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

Pass `--json` (or pipe stdout) for machine-readable JSON output; both `--key value` and `--key=value` are supported.

## 🔒 Security

- **Read-only sources**: `~/.codex/**` is never written, moved, or deleted.
- **Credential isolation**: `auth.json` and `chrome-native-hosts*.json` are never read or migrated.
- **No silent overwrites**: Dry-run by default; `settings.yaml` is never edited automatically; profile `package.json` is backed up before registering a Local Bundle.

## 🤝 Thanks & License

Thanks to [@Nwflower](https://github.com/Nwflower) (`dsh-chat-import`), [@mbj733](https://github.com/mbj733) (PR #3), [@j422917558](https://github.com/j422917558) (Issue #2), [dsh-mnemon](https://github.com/omdsh-dev/dsh-mnemon), and [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).

MIT — see [LICENSE](LICENSE).
