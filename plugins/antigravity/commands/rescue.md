---
description: Delegate investigation, a fix, or follow-up work to Google Antigravity (agy) through the rescue subagent
argument-hint: "[--background|--wait] [--resume|--fresh] [--read-only|--write|--full-access] [--model <id|neon|carbon|hydrogen|opus|sonnet>] [--effort <none|low|medium|high|xhigh|max>] [what Antigravity should investigate, solve, or continue]"
allowed-tools: Bash(node:*), AskUserQuestion, Agent
---

Invoke the `antigravity:antigravity-rescue` subagent via the `Agent` tool (`subagent_type: "antigravity:antigravity-rescue"`), forwarding the raw user request as the prompt.
It is a subagent, not a skill: do not call `Skill(antigravity:antigravity-rescue)` or `Skill(antigravity:rescue)` (that re-enters this command).
The final user-visible response must be Antigravity's output verbatim.

Raw user request:
$ARGUMENTS

Execution mode:

- `--background` and `--wait` are execution flags. Leave them in the forwarded request; the subagent maps them.
- Default to foreground unless the task looks large or open-ended, in which case the subagent may choose background.
- If the request includes `--resume` or `--fresh`, do not ask whether to continue.
- Otherwise check for a resumable Antigravity task from this folder:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" task-resume-candidate --json
```

- If it reports `available: true`, use `AskUserQuestion` exactly once with two choices: `Continue current Antigravity thread` and `Start a new Antigravity thread`. Put the continue option first with `(Recommended)` only if the user is clearly following up ("continue", "keep going", "apply the fix"); otherwise recommend a new thread. Add `--resume` or `--fresh` accordingly.
- If it reports `available: false`, route normally.

Operating rules:

- Return the companion output verbatim. No paraphrase, summary or commentary.
- Never add `--full-access` unless the user wrote it or explicitly asked Antigravity to run terminal commands.
- If the output says the agy CLI is missing or not signed in, tell the user to run `/antigravity:setup`.
- If the user gave no request, ask what Antigravity should investigate or do.
