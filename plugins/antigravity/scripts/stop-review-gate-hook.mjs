#!/usr/bin/env node
// Stop hook. When the review gate is on for this workspace, Antigravity reviews
// the turn Claude just finished. A BLOCK answer stops Claude from ending the
// turn and feeds the reason back so it can fix the problem first.
// When the gate is off it only notes jobs that are still running.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  PLUGIN_ROOT, SCRIPTS_DIR, SESSION_ID_ENV,
  getConfig, listJobs, isActive, refresh, findAgy, workspaceRoot,
} from "./lib/core.mjs";

const TIMEOUT_MS = 15 * 60 * 1000;

function readInput() {
  try { const raw = fs.readFileSync(0, "utf8").trim(); return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}
const note = (m) => { if (m) process.stderr.write(`${m}\n`); };
const decide = (payload) => process.stdout.write(`${JSON.stringify(payload)}\n`);

function changesBlock(cwd) {
  const inGit = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd }).status === 0;
  if (!inGit) return "Change list: this folder is not a git repository, so no change list is available. Read the files Claude mentions if you need to.";
  const status = spawnSync("git", ["status", "--short", "--untracked-files=all"], { cwd, encoding: "utf8" }).stdout || "";
  let diff = spawnSync("git", ["diff", "HEAD"], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stdout || "";
  if (diff.length > 100_000) diff = diff.slice(0, 100_000) + "\n[diff truncated]";
  if (!status.trim()) return "Change list: the working tree is clean (no uncommitted changes).";
  return `Uncommitted changes (git status --short):\n${status}\nDiff against HEAD (may include changes from earlier turns):\n${diff}`;
}

export function parseVerdict(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return { ok: false, reason: "The Antigravity stop-time review returned no output. Run /antigravity:review --wait manually or turn the gate off with /antigravity:setup --disable-review-gate." };
  const first = text.split(/\r?\n/, 1)[0].trim().replace(/^\*+|\*+$/g, "");
  if (first.startsWith("ALLOW:") || first === "ALLOW") return { ok: true };
  if (first.startsWith("BLOCK:")) {
    return { ok: false, reason: `Antigravity's stop-time review found issues to fix before ending the turn: ${first.slice(6).trim() || text}` };
  }
  return { ok: false, reason: "The Antigravity stop-time review returned an unexpected answer. Run /antigravity:review --wait manually or turn the gate off with /antigravity:setup --disable-review-gate." };
}

function main() {
  const input = readInput();
  const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const sid = input.session_id || process.env[SESSION_ID_ENV] || null;
  const jobs = listJobs().map(refresh).filter((j) => (!sid || j.sessionId === sid) && isActive(j));
  const runningNote = jobs[0]
    ? `Antigravity job ${jobs[0].id} is still running. Check /antigravity:status, or /antigravity:cancel ${jobs[0].id} to stop it.`
    : null;

  if (!getConfig(cwd).stopReviewGate) { note(runningNote); return; }
  if (!findAgy()) { note("Antigravity review gate is on but the agy CLI was not found. Run /antigravity:setup."); note(runningNote); return; }

  const last = String(input.last_assistant_message ?? "").trim();
  const tpl = fs.readFileSync(path.join(PLUGIN_ROOT, "prompts", "stop-review-gate.md"), "utf8");
  const prompt = tpl
    .replace("{{CLAUDE_RESPONSE_BLOCK}}", last ? `Previous Claude response:\n${last}` : "Previous Claude response: (not available)")
    .replace("{{CHANGES_BLOCK}}", changesBlock(workspaceRoot(cwd)));

  const r = spawnSync(process.execPath, [path.join(SCRIPTS_DIR, "agy-companion.mjs"), "task", "--json", "--read-only", "--kind", "stop-review", prompt], {
    cwd, encoding: "utf8", timeout: TIMEOUT_MS,
    env: { ...process.env, ...(sid ? { [SESSION_ID_ENV]: sid } : {}) },
  });
  let verdict;
  if (r.error?.code === "ETIMEDOUT") verdict = { ok: false, reason: "The Antigravity stop-time review timed out after 15 minutes. Run /antigravity:review --wait manually or turn the gate off." };
  else if (r.status !== 0) verdict = { ok: false, reason: `The Antigravity stop-time review failed: ${(r.stderr || r.stdout || "").trim() || "unknown error"}` };
  else {
    try { verdict = parseVerdict(JSON.parse(r.stdout).rawOutput); }
    catch { verdict = { ok: false, reason: "The Antigravity stop-time review returned invalid JSON. Run /antigravity:review --wait manually or turn the gate off." }; }
  }
  if (!verdict.ok) { decide({ decision: "block", reason: runningNote ? `${runningNote} ${verdict.reason}` : verdict.reason }); return; }
  note(runningNote);
}

try { main(); } catch (e) { process.stderr.write(`${e?.message || e}\n`); process.exitCode = 1; }
