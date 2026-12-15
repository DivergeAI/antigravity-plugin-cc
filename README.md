# Antigravity plugin for Claude Code

Created by **Abdulaziz Alshamsi**.

Use [Google Antigravity](https://antigravity.google) from inside Claude Code: hand it a task, get a second-opinion code review from a different model family, run work in the background, and resume or cancel it later.

It drives the Antigravity CLI (`agy`) in print mode. Its structure is modelled on the [Codex plugin for Claude Code](https://github.com/openai/codex-plugin-cc).

> Not affiliated with Google or Anthropic.

## Requirements

- Claude Code
- Node.js 18.18 or newer
- The Antigravity CLI installed and signed in: `agy --version` and `agy login`

## Install

```bash
claude plugin marketplace add DivergeAI/antigravity-plugin-cc
claude plugin install antigravity@divergeai-antigravity
```

Then restart Claude Code and run `/antigravity:setup`.

## Commands

| Command | What it does |
|---|---|
| `/antigravity:setup` | Checks that `agy` is installed and signed in, and shows your quota. |
| `/antigravity:rescue <task>` | Hands a task to Antigravity through the `antigravity-rescue` subagent. |
| `/antigravity:review` | Read-only review of uncommitted git changes, or of a branch with `--base <ref>`. |
| `/antigravity:adversarial-review [focus]` | Read-only review that challenges the approach, trade-offs and assumptions. |
| `/antigravity:status [job] [--all]` | Lists running and recent jobs for this folder. |
| `/antigravity:result [job]` | Shows the full output of a finished job. |
| `/antigravity:cancel [job]` | Stops a running background job. |

Claude can also call the `antigravity-rescue` subagent on its own when it wants a second pass.

### Examples

```text
/antigravity:rescue --read-only find why the signup form rejects valid emails
/antigravity:rescue --background --model gemini-4-hydrogen-high refactor the report builder into smaller functions
/antigravity:rescue --resume apply the top fix
/antigravity:review --base main
/antigravity:adversarial-review is caching at this layer the right choice?
```

## Access levels

| Flag | Antigravity may | How it is enforced |
|---|---|---|
| `--read-only` | Read files only | `agy` deny rules `write_file(/)` and `command(*)` |
| `--write` (rescue default) | Create and edit files; no terminal commands | `--mode accept-edits`; print mode auto-denies commands |
| `--full-access` | Edit files and run commands anywhere | `--dangerously-skip-permissions`; use only when you mean it |

Reviews always run read-only. In testing, `agy --sandbox` did not stop writes outside the working folder, so the plugin does not rely on it as a safety layer.

Other flags: `--model <id>` (see `agy models`), `--effort none|low|medium|high|xhigh|max`, `--background`, `--wait`, `--resume` / `--fresh`, `--timeout <seconds>`.

When a run is blocked by its access level, the output says which action was blocked and which flag would allow it.

## How it works

`plugins/antigravity/scripts/agy-companion.mjs` runs `agy -p … --output-format json`, records each run as a job in `~/.claude/antigravity-companion/jobs/`, and renders the result. Background runs are detached worker processes, so they survive the slash command that started them. `--resume` passes the previous run's conversation id back to `agy --conversation`.

Not ported from the Codex plugin yet: transferring a Claude session into Antigravity, and the stop-time review gate.

## Development

```bash
npm test             # runs the suite against a fake agy (no network, no quota)
npm run check-version
claude plugin validate .
```

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
