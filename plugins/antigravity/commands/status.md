---
description: Show active and recent Antigravity jobs for this folder, with live progress; optionally wait for one to finish
argument-hint: '[job-id] [--wait] [--timeout-ms <ms>] [--all]'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" status $ARGUMENTS`

- No job id and no `--wait`: show the table as-is, no extra prose.
- With a job id, or with `--wait`: show the full output without condensing it.
