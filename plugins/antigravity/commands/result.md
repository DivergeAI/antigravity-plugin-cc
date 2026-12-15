---
description: Show the stored output of a finished Antigravity job
argument-hint: '[job-id]'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" result $ARGUMENTS`

Present the full output to the user. Do not summarize it. Keep the job id, status, file paths, blocked actions and the conversation id exactly as shown.
