# Antigravity plugin for Claude Code

Created by **Abdulaziz Alshamsi**.

Use [Google Antigravity](https://antigravity.google) from inside Claude Code: hand it a task, get a second-opinion code review from a different model family, let it review every turn Claude finishes, run work in the background with live progress, and move a Claude session over to Antigravity.

It drives the Antigravity CLI (`agy`) in print mode. Its structure and feature set mirror the [Codex plugin for Claude Code](https://github.com/openai/codex-plugin-cc).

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
| `/antigravity:setup [--enable-review-gate\|--disable-review-gate]` | Checks that `agy` is installed and signed in, shows your quota, and turns the stop-time review gate on or off for this workspace. |
| `/antigravity:rescue <task>` | Hands a task to Antigravity through the `antigravity-rescue` subagent. |
| `/antigravity:review` | Read-only review of uncommitted git changes, or of a branch with `--base <ref>`. Structured findings ranked by severity. |
| `/antigravity:adversarial-review [focus]` | Read-only review that challenges the approach, trade-offs and assumptions. |
| `/antigravity:status [job] [--wait] [--timeout-ms <ms>] [--all]` | Lists jobs with live progress (current step and tool), or waits for one to finish. |
| `/antigravity:result [job]` | Shows the full output of a finished job. |
| `/antigravity:cancel [job]` | Stops a running background job. |
| `/antigravity:transfer [--source <jsonl>]` | Hands the current Claude session to Antigravity as a new conversation you continue with `agy -r <id>`. |

Claude can also call the `antigravity-rescue` subagent on its own when it wants a second pass.

### Examples

```text
/antigravity:rescue --read-only find why the signup form rejects valid emails
/antigravity:rescue --background --model hydrogen refactor the report builder into smaller functions
/antigravity:status --wait
/antigravity:rescue --resume apply the top fix
/antigravity:review --base main
/antigravity:adversarial-review is caching at this layer the right choice?
/antigravity:setup --enable-review-gate
/antigravity:transfer
```

## Access levels

| Flag | Antigravity may | How it is enforced |
|---|---|---|
| `--read-only` | Read files only | `agy` deny rules `write_file(/)` and `command(*)` |
| `--write` (rescue default) | Create and edit files inside the project folder; no terminal commands | `--mode accept-edits`; print mode auto-denies writes outside the folder and all commands |
| `--full-access` | Edit files and run commands anywhere | `--dangerously-skip-permissions`; use only when you mean it |

Reviews, the review gate and transfer always run read-only. All three limits were verified against `agy` 1.5.30. `agy --sandbox` did not stop writes outside the folder in testing, so the plugin does not rely on it.

Other flags: `--model <name|id>` (see Models below), `--effort none|low|medium|high|xhigh|max`, `--background`, `--wait`, `--resume` / `--fresh`, `--timeout <seconds>`.

When a run is blocked by its access level, the output says which action was blocked and which flag would allow it.

## Models

With no `--model`, Antigravity uses the model currently selected in Antigravity itself. Every result header names the model that actually answered, for example `model: Gemini 4 Neon (High) (Antigravity default)`.

Pass a full id from `agy models`, or a short name like the Codex plugin's `spark`:

| Short name | Model id | Levels (`name-level`) |
|---|---|---|
| `neon` | `gemini-4-neon-high` | low, medium, high, xhigh |
| `carbon` | `gemini-4-carbon-high` | low, medium, high |
| `hydrogen` | `gemini-4-hydrogen-high` | low, medium, high, xhigh |
| `opus` | `claude-opus-5-5-high` | low, medium, high |
| `sonnet` | `claude-sonnet-5-5-medium` | low, medium |

Examples: `--model hydrogen-xhigh`, `--model opus-low`. Any other value is passed to `agy` unchanged.

## Stop-time review gate

`/antigravity:setup --enable-review-gate` turns it on for the current workspace. From then on, each time Claude finishes a turn, a `Stop` hook asks Antigravity (read-only) to review that turn's file changes. Antigravity answers `ALLOW` or `BLOCK`. On `BLOCK`, Claude is sent back with the reason to fix the problem before it can stop. Turns with no file changes are allowed straight away.

Each review uses Antigravity quota and adds some time to every turn. Turn it off with `/antigravity:setup --disable-review-gate`.

## Session transfer

`/antigravity:transfer` reads the current Claude transcript (found through the `SessionStart` hook, or passed with `--source`). It condenses the transcript into user and Claude messages, tool calls and short results, then opens a new Antigravity conversation with it. Antigravity replies with the goal, what is done, open items and the rules you set. You continue in a terminal with `agy -r <conversation-id>`. Only files under `~/.claude/projects/` are accepted.

Antigravity has no native import of Claude sessions, so this is a condensed handoff rather than a full replay.

## How it works

- `scripts/agy-companion.mjs` runs `agy -p … --output-format stream-json`. It records each run as a job in `~/.claude/antigravity-companion/jobs/` and updates the job's progress from the stream.
- Background runs are detached worker processes, so they survive the command that started them.
- `--resume` passes the previous run's conversation id back to `agy --conversation`.
- `agy` does not report the model in its output, so each run writes its own log (`--log-file`); the companion reads the model from it and deletes the log after a successful run.
- Reviews pass `schemas/review-output.schema.json` to `agy --json-schema` and render the structured result.
- `SessionStart` and `SessionEnd` hooks tag jobs with the Claude session. When a session ends, its running jobs are stopped and its job records are removed.
- The `antigravity-prompting` skill gives the rescue agent a prompt structure, recipes and antipatterns for Antigravity.

## Development

```bash
npm test             # 32 tests against a fake agy (no network, no quota)
npm run check-version
claude plugin validate .
```

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
