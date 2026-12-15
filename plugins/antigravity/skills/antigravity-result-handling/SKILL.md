---
name: antigravity-result-handling
description: How Claude should treat output returned by Antigravity (agy) runs, reviews and rescue tasks
user-invocable: false
---

# Handling Antigravity results

- Antigravity output is a second opinion from another model (Gemini or another model the user picked). Treat it as input to verify, not as fact.
- When showing it to the user, present it verbatim first if the command asked for verbatim output. Add your own assessment only after, clearly separated, and only if the user wants it.
- Before acting on a finding, check it against the actual files. Say which findings you confirmed, which you could not reproduce, and which you disagree with and why.
- If the result lists **Blocked by the access level**, the run could not finish part of the task. Tell the user what was blocked and offer the next access level (`--write` for edits, `--full-access` for terminal commands). Never raise the access level without the user's yes.
- If Antigravity edited files (`--write` or `--full-access`), review the changes (`git diff` or read the files) before telling the user the task is done.
- Never claim Antigravity did something the output does not show.
