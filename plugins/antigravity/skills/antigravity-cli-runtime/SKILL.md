---
name: antigravity-cli-runtime
description: Internal helper contract for calling the Antigravity companion runtime (agy CLI) from Claude Code
user-invocable: false
---

# Antigravity runtime

Use this skill inside the `antigravity:antigravity-rescue` subagent, or whenever Claude needs to call Antigravity directly.

Primary helper:
- `node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" task [flags] "<task text>"`

Flags understood by `task`:
- `--read-only` (the script's default): Antigravity may read files only. File writes and all terminal commands are denied with permission rules (`write_file(/)`, `command(*)`).
- `--write`: Antigravity may create and edit files inside the project folder (`--mode accept-edits`). Writes outside the folder and terminal commands are auto-denied because print mode cannot ask for approval (both verified).
- `--full-access`: passes `--dangerously-skip-permissions`. Commands and edits anywhere on the machine. Only on the user's explicit request. Note: `agy --sandbox` was tested and does NOT stop writes outside the folder, so it is not used as a safety layer.
- `--model <id>` or a short name: `neon`, `carbon`, `hydrogen` (Gemini 4, default level high), `opus` (Claude Opus 5.5, high), `sonnet` (Claude Sonnet 5.5, medium); add a level like `hydrogen-xhigh`. Unset means Antigravity's own selected model; the result header always names the model that answered.
- `--effort <none|low|medium|high|xhigh|max>`, `--timeout <seconds>` (0 = no limit).
- `--resume-last`: continue the most recent Antigravity task conversation started from this folder.
- `--background`: the companion starts a detached worker and prints a job id right away.

Other subcommands: `setup [--json] [--enable-review-gate|--disable-review-gate]`, `transfer [--source <jsonl>]`, `status [job] [--wait] [--timeout-ms <ms>] [--all]`, `review [--base <ref>] [--scope auto|working-tree|branch] [--background]`, `adversarial-review [same] [focus text]`, `result [job]`, `cancel [job]`, `task-resume-candidate --json`.

Rules:
- One `task` call per handoff. Return its stdout unchanged.
- Strip `--wait`, `--resume`, `--fresh` from the task text; map `--resume` to `--resume-last`.
- Do not solve the task yourself or add analysis outside the forwarded prompt. You may tighten the user's wording into a clearer prompt (goal, files, constraints, what "done" looks like), nothing more.
- Job records live in `~/.claude/antigravity-companion/jobs/`; per-workspace config (review gate) in `~/.claude/antigravity-companion/config/`.
- Use the `antigravity-prompting` skill to shape the task text.
