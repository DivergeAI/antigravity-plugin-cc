---
description: Run an Antigravity review that challenges the approach and design choices (read-only)
argument-hint: '[--wait|--background] [--base <ref>] [--scope auto|working-tree|branch] [focus ...]'
disable-model-invocation: true
allowed-tools: Read, Glob, Grep, Bash(node:*), Bash(git:*), AskUserQuestion
---

Run an adversarial, read-only Antigravity review. It questions the chosen approach, trade-offs and assumptions, not just defects.

Raw arguments:
`$ARGUMENTS`

Core constraint:
- Review only. Do not fix anything. Return Antigravity's output verbatim. Keep the user's focus text unchanged.

Execution mode: same as `/antigravity:review` (ask `Wait for results` / `Run in background` once unless `--wait` or `--background` was given; recommend waiting only for a 1-2 file change).

Foreground:
```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" adversarial-review $ARGUMENTS
```
Use a Bash `timeout` of 600000. Return stdout verbatim.

Background: add `--background` to the same command, then tell the user: "Antigravity adversarial review started in the background. Check `/antigravity:status` for progress."
