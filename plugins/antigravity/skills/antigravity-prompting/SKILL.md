---
name: antigravity-prompting
description: How to turn a request into a strong prompt for Google Antigravity (agy) before a rescue handoff - structure, recipes for common task types, and mistakes to avoid
user-invocable: false
---

# Prompting Antigravity

Use this when shaping the task text for `agy-companion.mjs task`. Antigravity runs one non-interactive turn: it cannot ask you a clarifying question, so the prompt must carry everything it needs.

## The five blocks

Write the prompt in this order. Skip a block only when it truly has nothing to say.

1. **Goal**: one sentence with the outcome, not the activity. "Signup accepts valid plus-addressed emails" beats "look at the email validation".
2. **Context**: the files, folders, commands or error text that matter, with exact paths. Paste the error verbatim. Say what was already tried and ruled out.
3. **Constraints**: what must not change (public API, file formats, other folders), the access level it has, style or language rules.
4. **Definition of done**: how to tell it worked: a test that must pass, a command whose output must change, a file that must exist with certain content.
5. **Output**: what to report back: changed files with a one-line reason each, the root cause, open risks. Ask for paths relative to the project.

XML-style tags (`<goal>`, `<context>`, `<constraints>`, `<done>`, `<output>`) work well and keep long prompts scannable. See `references/prompt-blocks.md`.

## Rules

- One task per handoff. Split "fix X and also refactor Y" into two runs.
- Name the access level in the prompt too ("you can edit files in this folder but cannot run commands") so it plans around it instead of failing on a blocked tool.
- In `--write` mode it cannot run tests. Ask it to say which command the user should run to verify, rather than claiming success.
- For a follow-up on the same thread (`--resume-last`), send only the delta: "Apply finding 2 only; keep the rest as is."
- Keep Claude's own conclusions out of the prompt when you want an independent second opinion. Give the evidence, not the verdict.

Recipes for diagnosis, fixes, research, refactors and second opinions: `references/recipes.md`. Common mistakes: `references/antipatterns.md`.
