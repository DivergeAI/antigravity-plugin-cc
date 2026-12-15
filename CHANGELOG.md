# Changelog

## 0.1.0 (2026-12-15)

- First release.
- Commands: `/antigravity:setup`, `/antigravity:rescue`, `/antigravity:review`, `/antigravity:adversarial-review`, `/antigravity:status`, `/antigravity:result`, `/antigravity:cancel`.
- `antigravity-rescue` subagent and two internal skills.
- Three access levels: read-only (writes and commands denied by permission rules), write (file edits, commands blocked), full access (explicit opt-in).
- Background jobs with status, result, cancel and conversation resume.
