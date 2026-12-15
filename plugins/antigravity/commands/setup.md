---
description: Check whether the Antigravity CLI (agy) is installed and signed in, and show quota
allowed-tools: Bash(node:*)
---

Run:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" setup
```

Present the output to the user. If agy is missing, point them to https://antigravity.google (do not download anything yourself). If it is not signed in, keep the guidance to run `!agy login`.
