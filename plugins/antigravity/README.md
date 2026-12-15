# Antigravity plugin for Claude Code

Use Google Antigravity (the `agy` CLI) from inside Claude Code, the same way the OpenAI Codex plugin uses Codex: hand it a task, get a second-opinion review from a different model family, run work in the background, and resume or cancel it later.

## Commands

| Command | What it does |
|---|---|
| `/antigravity:setup` | Checks that `agy` is installed and signed in, and shows your quota. |
| `/antigravity:rescue <task>` | Hands a task to Antigravity through the `antigravity-rescue` subagent. |
| `/antigravity:review` | Read-only review of your uncommitted git changes (or `--base <ref>`). |
| `/antigravity:adversarial-review [focus]` | Read-only review that challenges the approach and design choices. |
| `/antigravity:status [job] [--all]` | Lists running and recent jobs. |
| `/antigravity:result [job]` | Shows a finished job's full output. |
| `/antigravity:cancel [job]` | Stops a running background job. |

## Access levels

- `--read-only`: reads only. File writes and every terminal command are blocked by `agy` permission rules. Reviews always use this.
- `--write` (rescue default): may create and edit files. Terminal commands stay blocked, because print mode cannot ask for approval.
- `--full-access`: `--dangerously-skip-permissions`. Commands and edits anywhere. Only when you ask for it. `agy --sandbox` was tested and does not stop writes outside the folder, so it is not relied on.

Other flags: `--model <id>` (see `agy models`), `--effort none|low|medium|high|xhigh|max`, `--background`, `--resume` / `--fresh`, `--timeout <seconds>`.

## Notes

- Job records are kept in `~/.claude/antigravity-companion/jobs/`.
- Not ported from the Codex plugin: session transfer and the stop-time review gate.
- Requires Node 18+ and the `agy` CLI signed in (`agy login`).
