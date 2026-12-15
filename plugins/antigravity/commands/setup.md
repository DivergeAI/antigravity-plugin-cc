---
description: Check whether the Antigravity CLI (agy) is ready, show quota, and optionally toggle the stop-time review gate
argument-hint: '[--enable-review-gate|--disable-review-gate]'
allowed-tools: Bash(node:*), AskUserQuestion
---

Run:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" setup $ARGUMENTS
```

Present the output to the user.

- If agy is missing: Antigravity is not installed through npm, so do not try to install it. Point the user to https://antigravity.google and to `!agy install` and `!agy login` afterwards. Do not download anything yourself.
- If it is installed but not signed in, keep the guidance to run `!agy login`.
- When the review gate was just turned on, add one line: every time Claude finishes a turn in this workspace, Antigravity reviews the files changed in that turn (read-only) and can send Claude back to fix problems. It uses Antigravity quota and can add up to a few minutes per turn.
