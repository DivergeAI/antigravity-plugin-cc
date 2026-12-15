---
description: Hand the current Claude Code session to Antigravity as a new conversation you can continue with agy
argument-hint: "[--source <claude-jsonl>] [--model <id>]"
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" transfer $ARGUMENTS`

Present the output exactly as returned. Keep the Antigravity conversation id and the `agy -r <id>` command intact.
If it says the transcript could not be identified, tell the user to retry with `--source <path-to-claude-jsonl>` (session files live under `~/.claude/projects/`).
