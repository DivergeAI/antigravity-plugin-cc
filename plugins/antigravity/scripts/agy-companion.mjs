#!/usr/bin/env node
// Antigravity companion: a thin runtime that lets Claude Code drive the
// Google Antigravity CLI (`agy`) in print mode, with job tracking so runs can
// go to the background and be inspected, resumed or cancelled later.
//
// Subcommands: setup | task | review | adversarial-review | status | result |
//              cancel | task-resume-candidate | _worker (internal)

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url);
const STATE_DIR = process.env.AGY_COMPANION_STATE_DIR
  || path.join(os.homedir(), ".claude", "antigravity-companion", "jobs");
const MAX_PROMPT_CHARS = 200_000;
const READ_ONLY_SETTINGS = JSON.stringify({
  permissions: { deny: ["write_file(/)", "command(*)"] },
});
const EFFORTS = new Set(["none", "low", "medium", "high", "xhigh", "max"]);

// ---------- helpers ----------

function tokenize(str) {
  const out = [];
  let cur = "", q = null, has = false;
  for (const ch of str) {
    if (q) {
      if (ch === q) q = null; else cur += ch;
    } else if (ch === '"' || ch === "'") { q = ch; has = true; }
    else if (/\s/.test(ch)) { if (cur || has) out.push(cur); cur = ""; has = false; }
    else cur += ch;
  }
  if (cur || has) out.push(cur);
  return out;
}

function parseArgs(argv) {
  const toks = argv.length === 1 ? tokenize(argv[0]) : argv.filter((a) => a !== "");
  const o = { flags: {}, rest: [] };
  const valued = new Set(["--model", "--effort", "--base", "--scope", "--timeout", "--cwd"]);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (valued.has(t)) { o.flags[t.slice(2)] = toks[++i]; continue; }
    if (/^--[a-z-]+$/.test(t)) { o.flags[t.slice(2)] = true; continue; }
    o.rest.push(t);
  }
  o.text = o.rest.join(" ").trim();
  return o;
}

function findAgy() {
  if (process.env.AGY_BIN && fs.existsSync(process.env.AGY_BIN)) return process.env.AGY_BIN;
  const w = spawnSync("/bin/sh", ["-lc", "command -v agy"], { encoding: "utf8" });
  const p = (w.stdout || "").trim();
  if (p && fs.existsSync(p)) return p;
  const fallback = path.join(os.homedir(), ".local", "bin", "agy");
  return fs.existsSync(fallback) ? fallback : null;
}

const ensureState = () => fs.mkdirSync(STATE_DIR, { recursive: true });
const jobFile = (id) => path.join(STATE_DIR, `${id}.json`);
const saveJob = (job) => { ensureState(); fs.writeFileSync(jobFile(job.id), JSON.stringify(job, null, 2)); };
function loadJob(id) {
  try { return JSON.parse(fs.readFileSync(jobFile(id), "utf8")); } catch { return null; }
}
function listJobs() {
  ensureState();
  return fs.readdirSync(STATE_DIR).filter((f) => f.endsWith(".json"))
    .map((f) => loadJob(f.slice(0, -5))).filter(Boolean)
    .sort((a, b) => (b.startedAt || "").localeCompare(a.startedAt || ""));
}
function newId() {
  const d = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  return `agy-${d}-${crypto.randomBytes(2).toString("hex")}`;
}
function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}
function refresh(job) {
  if ((job.status === "running" || job.status === "queued") && !alive(job.workerPid) && !alive(job.agyPid)) {
    job.status = "lost";
    job.error = job.error || "Process ended without recording a result.";
    saveJob(job);
  }
  return job;
}
const short = (s, n = 70) => { s = (s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const secs = (j) => j.durationSeconds != null ? `${Math.round(j.durationSeconds)}s`
  : j.startedAt ? `${Math.round((Date.now() - Date.parse(j.startedAt)) / 1000)}s` : "";

// ---------- running agy ----------

function agyArgs(job) {
  const a = ["-p", job.prompt, "--output-format", "json", "--print-timeout", `${job.timeout || 0}s`];
  if (job.model) a.push("--model", job.model);
  if (job.effort) a.push("--effort", job.effort);
  if (job.resumeConversation) a.push("--conversation", job.resumeConversation);
  if (job.access === "read-only") a.push("--settings", READ_ONLY_SETTINGS);
  else if (job.access === "write") a.push("--mode", "accept-edits");
  else if (job.access === "full") a.push("--dangerously-skip-permissions");
  return a;
}

function runJob(job) {
  return new Promise((resolve) => {
    const bin = findAgy();
    if (!bin) {
      Object.assign(job, { status: "failed", error: "agy CLI not found. Run /antigravity:setup.", endedAt: new Date().toISOString() });
      saveJob(job); return resolve(job);
    }
    const child = spawn(bin, agyArgs(job), { cwd: job.cwd, stdio: ["ignore", "pipe", "pipe"] });
    job.status = "running"; job.agyPid = child.pid; saveJob(job);
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code, signal) => {
      const latest = loadJob(job.id) || job;
      if (latest.status === "cancelled") return resolve(latest);
      const lines = out.split("\n");
      let parsed = null; const notes = [];
      for (const l of lines) {
        const t = l.trim(); if (!t) continue;
        if (t.startsWith("{")) { try { parsed = JSON.parse(t); continue; } catch { /* fall through */ } }
        notes.push(t);
      }
      job.endedAt = new Date().toISOString();
      job.notes = [...notes, ...err.split("\n").map((s) => s.trim()).filter((s) => s && !/^[IW]\d{4} /.test(s))].slice(0, 20);
      if (parsed) {
        job.conversationId = parsed.conversation_id;
        job.response = parsed.response || "";
        job.usage = parsed.usage;
        job.durationSeconds = parsed.duration_seconds;
        job.deniedActions = parsed.denied_actions || [];
        job.status = parsed.status === "SUCCESS" ? "completed" : "failed";
        if (parsed.status !== "SUCCESS") job.error = parsed.error || parsed.status;
      } else {
        job.status = "failed";
        job.error = `agy exited (code ${code}${signal ? ", signal " + signal : ""}) without a JSON result.`;
      }
      if (job.durationSeconds == null) job.durationSeconds = (Date.parse(job.endedAt) - Date.parse(job.startedAt)) / 1000;
      saveJob(job); resolve(job);
    });
  });
}

function render(job) {
  const head = `## Antigravity ${job.kind} · ${job.status}\n` +
    `Job \`${job.id}\` · ${secs(job)} · access: ${job.access}` +
    (job.model ? ` · model: ${job.model}` : "") + (job.effort ? ` · effort: ${job.effort}` : "");
  const body = (job.response || "").replace(/\]\(file:\/\//g, "](").trim();
  const parts = [head, "", body || (job.error ? `**Error:** ${job.error}` : "_(Antigravity returned no text.)_")];
  if (job.error && body) parts.push("", `**Error:** ${job.error}`);
  if (job.deniedActions?.length) {
    const names = job.deniedActions.map((d) => `${d.action}${d.display_name ? ` (${d.display_name})` : ""}`).join(", ");
    parts.push("", `**Blocked by the access level:** ${names}.` +
      (job.access === "full" ? "" : " Re-run with `--write` for file edits or `--full-access` for terminal commands if you trust the task."));
  }
  const notes = (job.notes || []).filter((n) => !/denied_actions/.test(n));
  if (notes.length) parts.push("", "Notes from agy:", ...notes.map((n) => `> ${short(n, 300)}`));
  if (job.conversationId) parts.push("", `Conversation: \`${job.conversationId}\` · continue with \`/antigravity:rescue --resume …\` or \`agy -r ${job.conversationId}\``);
  return parts.join("\n");
}

async function launch(job, background) {
  saveJob(job);
  if (background) {
    const w = spawn(process.execPath, [SELF, "_worker", job.id], { cwd: job.cwd, detached: true, stdio: "ignore" });
    job.workerPid = w.pid; saveJob(job); w.unref();
    console.log(`Antigravity ${job.kind} started in the background as \`${job.id}\`.\nCheck progress with /antigravity:status and read it with /antigravity:result ${job.id}.`);
    return;
  }
  job.workerPid = process.pid; saveJob(job);
  const done = await runJob(job);
  console.log(render(done));
}

function baseJob(kind, o, prompt, access) {
  if (o.flags.effort && !EFFORTS.has(o.flags.effort)) {
    console.error(`Unknown effort "${o.flags.effort}". Use one of: ${[...EFFORTS].join(", ")}.`); process.exit(2);
  }
  if (prompt.length > MAX_PROMPT_CHARS) prompt = prompt.slice(0, MAX_PROMPT_CHARS) + "\n\n[Input truncated by the companion at 200k characters.]";
  return {
    id: newId(), kind, cwd: o.flags.cwd ? path.resolve(o.flags.cwd) : process.cwd(),
    prompt, summary: short(o.text || kind, 80), access,
    model: o.flags.model || null, effort: o.flags.effort || null,
    timeout: Number(o.flags.timeout) || 0,
    status: "queued", startedAt: new Date().toISOString(),
  };
}

function accessFrom(o, dflt) {
  if (o.flags["full-access"]) return "full";
  if (o.flags["read-only"]) return "read-only";
  if (o.flags.write) return "write";
  return dflt;
}

// ---------- subcommands ----------

async function cmdSetup(o) {
  const bin = findAgy();
  const r = { installed: !!bin, path: bin, version: null, authenticated: false, usage: null, stateDir: STATE_DIR };
  if (bin) {
    r.version = (spawnSync(bin, ["--version"], { encoding: "utf8" }).stdout || "").trim();
    const u = spawnSync(bin, ["usage"], { encoding: "utf8", timeout: 30_000 });
    const txt = `${u.stdout || ""}${u.stderr || ""}`;
    r.authenticated = /Limit Remaining/i.test(txt);
    r.usage = txt.split("\n").filter((l) => /Limit/i.test(l)).map((l) => l.trim().replace(/\t+/g, " · "));
  }
  if (o.flags.json) { console.log(JSON.stringify(r, null, 2)); return; }
  const lines = ["## Antigravity setup"];
  if (!bin) {
    lines.push("- agy CLI: **not found**.", "- Install Antigravity from https://antigravity.google, then run `!agy install` and `!agy login`.");
  } else {
    lines.push(`- agy CLI: ${r.version || "installed"} at \`${bin}\``);
    lines.push(`- Signed in: ${r.authenticated ? "yes" : "**no** — run `!agy login`"}`);
    if (r.usage?.length) lines.push("- Quota:", ...r.usage.map((l) => `  - ${l}`));
    lines.push("- Models: run `!agy models` to list them; pass one with `--model <id>`.");
  }
  lines.push(`- Job records: \`${STATE_DIR}\``);
  console.log(lines.join("\n"));
}

async function cmdTask(o) {
  if (!o.text) { console.error("No task text given. Say what Antigravity should do."); process.exit(2); }
  const job = baseJob("task", o, o.text, accessFrom(o, "read-only"));
  if (o.flags["resume-last"]) {
    const prev = listJobs().find((j) => j.cwd === job.cwd && j.kind === "task" && j.conversationId);
    if (prev) { job.resumeConversation = prev.conversationId; job.resumedFrom = prev.id; }
  }
  await launch(job, !!o.flags.background);
}

function git(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout || "", err: r.stderr || "" };
}

function collectChanges(o, cwd) {
  if (!git(["rev-parse", "--is-inside-work-tree"], cwd).ok) return { error: "not-git" };
  const base = o.flags.base;
  const scope = o.flags.scope || "auto";
  const hasHead = git(["rev-parse", "--verify", "HEAD"], cwd).ok;
  if (base || scope === "branch") {
    const ref = base || (git(["rev-parse", "--abbrev-ref", "origin/HEAD"], cwd).out.trim() || "main");
    const d = git(["diff", `${ref}...HEAD`], cwd);
    if (!d.ok) return { error: `git diff ${ref}...HEAD failed: ${d.err.trim()}` };
    return { label: `branch changes against ${ref}`, diff: d.out, untracked: [] };
  }
  const diff = hasHead ? git(["diff", "HEAD"], cwd).out : git(["diff", "--cached"], cwd).out + git(["diff"], cwd).out;
  const untracked = git(["ls-files", "--others", "--exclude-standard"], cwd).out.split("\n").filter(Boolean);
  return { label: "uncommitted changes in the working tree", diff, untracked };
}

function untrackedBlock(files, cwd) {
  let total = 0; const parts = [];
  for (const f of files.slice(0, 40)) {
    const p = path.join(cwd, f);
    try {
      const st = fs.statSync(p);
      if (!st.isFile() || st.size > 60_000) { parts.push(`--- ${f} (new file, ${st.size} bytes, not inlined)`); continue; }
      const txt = fs.readFileSync(p, "utf8");
      if (txt.includes("\u0000")) { parts.push(`--- ${f} (new binary file)`); continue; }
      total += txt.length; if (total > 150_000) { parts.push(`--- ${f} (skipped: size budget reached)`); continue; }
      parts.push(`--- ${f} (new file)\n${txt}`);
    } catch { /* ignore */ }
  }
  if (files.length > 40) parts.push(`… and ${files.length - 40} more new files not shown.`);
  return parts.join("\n\n");
}

async function cmdReview(o, adversarial) {
  const cwd = o.flags.cwd ? path.resolve(o.flags.cwd) : process.cwd();
  const ch = collectChanges(o, cwd);
  if (ch.error === "not-git") {
    console.log("This folder is not a git repository, so there are no changes to review.\nFor files outside git, use `/antigravity:rescue --read-only review <files> for <what to check>`.");
    return;
  }
  if (ch.error) { console.log(ch.error); return; }
  if (!ch.diff.trim() && !ch.untracked.length) { console.log(`Nothing to review: no ${ch.label}.`); return; }
  const focus = o.text ? `\nExtra focus from the user: ${o.text}\n` : "";
  const brief = adversarial
    ? `You are a skeptical senior reviewer. Challenge the approach itself, not only the code: question the design choices, trade-offs and hidden assumptions, and say where this could fail with real users, real data or scale. Say plainly if a simpler or safer approach exists.`
    : `You are a careful senior code reviewer. Find real defects: bugs, broken edge cases, security problems, data loss risks, and clear quality problems. Skip style nitpicks.`;
  const prompt = `${brief}
Review the ${ch.label} in this repository. Do not modify any files and do not run commands; everything you need is below, and you may read files in the repository for context.${focus}
Answer in Markdown:
1. **Verdict** — one line: ship, ship with fixes, or rework.
2. **Findings** — most severe first. For each: severity (high/medium/low), \`file:line\`, the problem, a concrete failure scenario, and the fix.
3. **Open questions** — only if something is genuinely unclear.
If you find nothing material, say so in one line.

=== DIFF ===
${ch.diff || "(no tracked-file diff)"}
${ch.untracked.length ? "\n=== NEW UNTRACKED FILES ===\n" + untrackedBlock(ch.untracked, cwd) : ""}`;
  const job = baseJob(adversarial ? "adversarial-review" : "review", o, prompt, "read-only");
  job.summary = short(`${adversarial ? "Adversarial review" : "Review"} of ${ch.label}${o.text ? ": " + o.text : ""}`, 80);
  await launch(job, !!o.flags.background);
}

function cmdStatus(o) {
  const id = o.rest[0];
  if (id) {
    const j = loadJob(id);
    if (!j) { console.log(`No job \`${id}\`.`); return; }
    refresh(j);
    const { prompt, ...meta } = j;
    console.log(JSON.stringify({ ...meta, prompt: short(prompt, 400) }, null, 2));
    return;
  }
  const cwd = process.cwd();
  const jobs = listJobs().filter((j) => o.flags.all || j.cwd === cwd).slice(0, 15).map(refresh);
  if (!jobs.length) { console.log(o.flags.all ? "No Antigravity jobs yet." : "No Antigravity jobs for this folder. Use --all to see every folder."); return; }
  const rows = ["| Job | Kind | Status | Started | Time | Summary |", "|---|---|---|---|---|---|"];
  for (const j of jobs) rows.push(`| \`${j.id}\` | ${j.kind} | ${j.status} | ${(j.startedAt || "").replace("T", " ").slice(0, 16)} | ${secs(j)} | ${short(j.summary, 60).replace(/\|/g, "/")} |`);
  rows.push("", "Read a finished job with `/antigravity:result <job>`; stop a running one with `/antigravity:cancel <job>`.");
  console.log(rows.join("\n"));
}

function cmdResult(o) {
  const cwd = process.cwd();
  const j = o.rest[0] ? loadJob(o.rest[0])
    : listJobs().map(refresh).find((x) => x.cwd === cwd && !["running", "queued"].includes(x.status));
  if (!j) { console.log("No finished Antigravity job found. Check /antigravity:status."); return; }
  refresh(j);
  if (["running", "queued"].includes(j.status)) { console.log(`Job \`${j.id}\` is still ${j.status} (${secs(j)}).`); return; }
  console.log(render(j));
}

function cmdCancel(o) {
  const cwd = process.cwd();
  const j = o.rest[0] ? loadJob(o.rest[0])
    : listJobs().map(refresh).find((x) => x.cwd === cwd && ["running", "queued"].includes(x.status));
  if (!j) { console.log("No running Antigravity job to cancel."); return; }
  for (const pid of [j.agyPid, j.workerPid]) {
    if (pid && pid !== process.pid && alive(pid)) { try { process.kill(pid, "SIGTERM"); } catch { /* ignore */ } }
  }
  j.status = "cancelled"; j.endedAt = new Date().toISOString();
  j.durationSeconds = (Date.parse(j.endedAt) - Date.parse(j.startedAt)) / 1000; saveJob(j);
  console.log(`Cancelled \`${j.id}\`.`);
}

function cmdResumeCandidate(o) {
  const cwd = process.cwd();
  const prev = listJobs().find((j) => j.cwd === cwd && j.kind === "task" && j.conversationId);
  const r = prev ? { available: true, jobId: prev.id, conversationId: prev.conversationId, summary: prev.summary } : { available: false };
  console.log(o.flags.json ? JSON.stringify(r) : (prev ? `Resumable: ${prev.id} — ${prev.summary}` : "No resumable Antigravity task in this folder."));
}

async function cmdWorker(id) {
  const job = loadJob(id);
  if (!job) process.exit(1);
  job.workerPid = process.pid; saveJob(job);
  await runJob(job);
}

// ---------- main ----------

const [sub, ...rest] = process.argv.slice(2);
const o = parseArgs(rest);
try {
  switch (sub) {
    case "setup": await cmdSetup(o); break;
    case "task": await cmdTask(o); break;
    case "review": await cmdReview(o, false); break;
    case "adversarial-review": await cmdReview(o, true); break;
    case "status": cmdStatus(o); break;
    case "result": cmdResult(o); break;
    case "cancel": cmdCancel(o); break;
    case "task-resume-candidate": cmdResumeCandidate(o); break;
    case "_worker": await cmdWorker(rest[0]); break;
    default:
      console.log("Usage: agy-companion.mjs <setup|task|review|adversarial-review|status|result|cancel|task-resume-candidate> [args]");
      process.exit(sub ? 2 : 0);
  }
} catch (e) {
  console.error(`Antigravity companion error: ${e?.message || e}`);
  process.exit(1);
}
