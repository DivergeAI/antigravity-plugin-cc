---
description: Run an Antigravity code review of local git changes (read-only)
argument-hint: '[--wait|--background] [--base <ref>] [--scope auto|working-tree|branch] [--model <id>]'
disable-model-invocation: true
allowed-tools: Read, Glob, Grep, Bash(node:*), Bash(git:*), AskUserQuestion
---

Run a read-only Antigravity review through the companion runtime.

Raw arguments:
`$ARGUMENTS`

Core constraint:
- Review only. Do not fix issues or suggest you are about to change anything. Return Antigravity's output verbatim.

Execution mode:
- `--wait`: run in the foreground without asking. `--background`: run in the background without asking.
- Otherwise estimate the size: `git status --short --untracked-files=all` and `git diff --shortstat HEAD` (or `git diff --shortstat <base>...HEAD` with `--base`). Recommend waiting only for a tiny change (about 1-2 files); otherwise recommend background. Then use `AskUserQuestion` once: `Wait for results` / `Run in background`, recommended option first with `(Recommended)`.

Foreground:
```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" review $ARGUMENTS
```
Use a Bash `timeout` of 600000. Return stdout verbatim.

Background: run the same command with `--background` added (the companion detaches and returns a job id). Then tell the user: "Antigravity review started in the background. Check `/antigravity:status` for progress, or `/antigravity:status <job> --wait` to wait for it."
