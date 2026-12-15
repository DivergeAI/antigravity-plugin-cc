# Changelog

## 0.2.1 (2026-12-15)

- Short model names, like the Codex plugin's `spark`: `neon`, `carbon`, `hydrogen`, `opus`, `sonnet`, with an optional level (`hydrogen-xhigh`, `opus-low`).
- Every result names the model that actually answered, including Antigravity's default, read from a per-run `agy` log that is deleted after a successful run.
- 32 tests.

## 0.2.0 (2026-12-15)

Brings the plugin to feature parity with the Codex plugin.

- Stop-time review gate: `/antigravity:setup --enable-review-gate` makes Antigravity review each Claude turn's file changes and block the stop on real problems.
- `/antigravity:transfer`: hands the current Claude session to Antigravity as a new conversation (condensed transcript), continued with `agy -r <id>`.
- `SessionStart` and `SessionEnd` hooks: jobs are tagged with the Claude session, resume candidates are limited to the session, and a session's jobs are stopped and cleaned up when it ends.
- Live progress: runs use `stream-json`; status shows the current step and tool.
- `/antigravity:status --wait [--timeout-ms]`.
- Structured reviews through `--json-schema` (verdict, summary, findings with file, lines, confidence and fix, next steps), rendered by severity.
- New `antigravity-prompting` skill (prompt blocks, recipes, antipatterns) used by the rescue agent.
- `task --json` output for scripting; prompts moved to `prompts/`.
- Verified that `--write` confines edits to the project folder.
- 29 tests.

## 0.1.0 (2026-12-15)

- First release.
- Commands: `/antigravity:setup`, `/antigravity:rescue`, `/antigravity:review`, `/antigravity:adversarial-review`, `/antigravity:status`, `/antigravity:result`, `/antigravity:cancel`.
- `antigravity-rescue` subagent and two internal skills.
- Three access levels: read-only (writes and commands denied by permission rules), write (file edits, commands blocked), full access (explicit opt-in).
- Background jobs with status, result, cancel and conversation resume.
