# Recipes

## Diagnosis only (use --read-only)

```text
<goal>Find the root cause of <symptom>. Do not fix it.</goal>
<context>Error: <verbatim>. Happens when <steps>. Started after <change, if known>. Relevant: <paths>.</context>
<output>Root cause with file:line evidence; the smallest fix you would make; confidence (high/medium/low) and what would raise it.</output>
```

## Targeted fix (use --write)

```text
<goal><behaviour> works for <case> without breaking <other case>.</goal>
<context>Root cause (already confirmed): <one line>. Files: <paths>.</context>
<constraints>Change only <files/functions>. No new dependencies. You cannot run commands.</constraints>
<done>Tell me the exact test or command I should run to confirm, and what it should print.</done>
<output>Diff summary per file; anything you were unsure about.</output>
```

## Research or comparison (use --read-only)

```text
<goal>Decide between <A> and <B> for <purpose> in this project.</goal>
<context>Current setup: <paths>. Requirements: <list>. Must work with: <constraints>.</context>
<output>A short table (criterion / A / B), a recommendation with the one reason that decides it, and the main risk of that choice.</output>
```

## Refactor (use --write)

```text
<goal>Split <module> into <parts> with no change in behaviour.</goal>
<constraints>Public functions keep their names and signatures. Keep tests passing; do not edit tests unless an import path moves.</constraints>
<done>List every moved symbol (old path -> new path).</done>
```

## Independent second opinion (use --read-only)

```text
<goal>Assess whether this change is correct and safe to ship.</goal>
<context>The change: <paths or diff>. What it is meant to do: <one line>. </context>
<output>Verdict (ship / fix first / rethink), findings most severe first with file:line and a failure scenario.</output>
```
Give the evidence and the intent, not Claude's own verdict, so the second opinion stays independent.

## Continue a thread (--resume-last)

```text
Apply only finding 2 from your last answer. Leave everything else unchanged and report the files you touched.
```
