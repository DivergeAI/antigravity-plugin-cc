# Prompt blocks for Antigravity

A template to fill in. Delete blocks you do not need.

```text
<goal>
One sentence: the outcome that should be true when you finish.
</goal>

<context>
- Project: what it is, in one line.
- Relevant files: path/to/file.ext (why it matters), path/to/other.ext
- Error or symptom (verbatim):
  <paste>
- Already tried / ruled out: ...
</context>

<constraints>
- Access: you may read files and edit files inside this folder; you cannot run terminal commands.
- Do not change: ...
- Keep: language, formatting, naming conventions as in the surrounding code.
</constraints>

<done>
- The behaviour that must hold, or the check the user will run: ...
</done>

<output>
1. Root cause (two or three sentences).
2. Files changed, one line each: path - what and why.
3. How to verify (exact command or steps).
4. Risks or follow-ups, if any.
</output>
```

## Why each block matters

- **goal**: an outcome lets the agent judge when to stop. An activity ("look into") invites wandering.
- **context**: without exact paths it spends its turn searching, and may fix the wrong copy of a file.
- **constraints**: an agent will "helpfully" rename, reformat or upgrade unless told not to.
- **done**: the single strongest lever on quality. A concrete check beats "make sure it works".
- **output**: a fixed report shape makes the result easy for Claude to verify and relay.
