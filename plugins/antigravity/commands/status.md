---
description: Show active and recent Antigravity jobs for this folder
argument-hint: '[job-id] [--all]'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" status $ARGUMENTS`

If no job id was given, show the table as-is with no extra prose. If a job id was given, show the full output without condensing it.
