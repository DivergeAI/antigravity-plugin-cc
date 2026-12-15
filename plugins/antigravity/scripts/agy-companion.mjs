#!/usr/bin/env node
// Antigravity companion: lets Claude Code drive the Google Antigravity CLI
// (`agy`) in print mode, with job tracking, live progress, background runs,
// structured reviews, a stop-time review gate and session transfer.
//
// Subcommands: setup | task | review | adversarial-review | status | result |
//              cancel | transfer | task-resume-candidate | _worker (internal)

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PLUGIN_ROOT, STATE_BASE, TRANSCRIPT_PATH_ENV,
  short, parseArgs, findAgy, saveJob, loadJob, listJobs, isActive, refresh, elapsed, phaseOf,
  killJob, runJob, render, baseJob, getConfig, setConfig, sessionId, nowIso,
} from "./lib/core.mjs";

const SELF = fileURLToPath(import.meta.url);
const REVIEW_SCHEMA = path.join(PLUGIN_ROOT, "schemas", "review-output.schema.json");

function out(job, o) {
  if (o.flags.json) {
    const { prompt, ...rest } = job;
    console.log(JSON.stringify({ ...rest, rawOutput: job.response ?? "" }));
  } else {
    console.log(render(job));
  }
}

async function launch(job, o) {
  saveJob(job);
  if (o.flags.background) {
    const w = spawn(process.execPath, [SELF, "_worker", job.id], { cwd: job.cwd, detached: true, stdio: "ignore", env: process.env });
    job.workerPid = w.pid; saveJob(job); w.unref();
    if (o.flags.json) { console.log(JSON.stringify({ id: job.id, status: "queued", background: true })); return; }
    console.log(`Antigravity ${job.kind} started in the background as \`${job.id}\`.\n` +
      `Check progress with /antigravity:status, wait for it with /antigravity:status ${job.id} --wait, and read it with /antigravity:result ${job.id}.`);
    return;
  }
  job.workerPid = process.pid; saveJob(job);
  out(await runJob(job), o);
}

function accessFrom(o, dflt) {
  if (o.flags["full-access"]) return "full";
  if (o.flags["read-only"]) return "read-only";
  if (o.flags.write) return "write";
  return dflt;
}

const inFolder = (j, cwd) => j.cwd === cwd;
const inSession = (j) => !sessionId() || !j.sessionId || j.sessionId === sessionId();

// ---------- setup ----------

async function cmdSetup(o) {
  const cwd = process.cwd();
  if (o.flags["enable-review-gate"] && o.flags["disable-review-gate"]) {
    console.error("Choose either --enable-review-gate or --disable-review-gate."); process.exit(2);
  }
  if (o.flags["enable-review-gate"]) setConfig(cwd, "stopReviewGate", true);
  if (o.flags["disable-review-gate"]) setConfig(cwd, "stopReviewGate", false);
  const cfg = getConfig(cwd);
  const bin = findAgy();
  const r = { installed: !!bin, path: bin, version: null, authenticated: false, usage: null,
    reviewGateEnabled: !!cfg.stopReviewGate, stateDir: STATE_BASE, sessionTracked: !!sessionId() };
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
    lines.push("- agy CLI: **not found**.",
      "- Install Antigravity from https://antigravity.google, then run `!agy install` (adds `agy` to your PATH) and `!agy login`.");
  } else {
    lines.push(`- agy CLI: ${r.version || "installed"} at \`${bin}\` (update with \`!agy update\`)`);
    lines.push(`- Signed in: ${r.authenticated ? "yes" : "**no** — run `!agy login`"}`);
    if (r.usage?.length) lines.push("- Quota:", ...r.usage.map((l) => `  - ${l}`));
    lines.push("- Models: run `!agy models` to list them; pass one with `--model <id>`.");
  }
  lines.push(`- Stop-time review gate for this workspace: **${r.reviewGateEnabled ? "on" : "off"}**` +
    (r.reviewGateEnabled ? " (turn off with `/antigravity:setup --disable-review-gate`)" : " (turn on with `/antigravity:setup --enable-review-gate`)"));
  lines.push(`- Job records: \`${STATE_BASE}\``);
  console.log(lines.join("\n"));
}

// ---------- task ----------

async function cmdTask(o) {
  if (!o.text) { console.error("No task text given. Say what Antigravity should do."); process.exit(2); }
  const job = baseJob(o.flags.kind || "task", o, o.text, accessFrom(o, "read-only"));
  if (o.flags["resume-last"]) {
    const prev = listJobs().find((j) => inFolder(j, job.cwd) && inSession(j) && j.kind === "task" && j.conversationId);
    if (prev) { job.resumeConversation = prev.conversationId; job.resumedFrom = prev.id; }
  }
  await launch(job, o);
}

// ---------- review ----------

function git(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout || "", err: r.stderr || "" };
}

export function collectChanges(o, cwd) {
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

export function untrackedBlock(files, cwd) {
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

function loadPrompt(name) { return fs.readFileSync(path.join(PLUGIN_ROOT, "prompts", `${name}.md`), "utf8"); }
const fill = (tpl, vars) => tpl.replace(/\{\{([A-Z_]+)\}\}/g, (_, k) => vars[k] ?? "");

async function cmdReview(o, adversarial) {
  const cwd = o.flags.cwd ? path.resolve(o.flags.cwd) : process.cwd();
  const ch = collectChanges(o, cwd);
  if (ch.error === "not-git") {
    console.log("This folder is not a git repository, so there are no changes to review.\nFor files outside git, use `/antigravity:rescue --read-only review <files> for <what to check>`.");
    return;
  }
  if (ch.error) { console.log(ch.error); return; }
  if (!ch.diff.trim() && !ch.untracked.length) { console.log(`Nothing to review: no ${ch.label}.`); return; }
  const prompt = fill(loadPrompt(adversarial ? "adversarial-review" : "review"), {
    TARGET: ch.label,
    FOCUS: o.text ? `Extra focus from the user: ${o.text}` : "",
    DIFF: ch.diff || "(no tracked-file diff)",
    UNTRACKED: ch.untracked.length ? `=== NEW UNTRACKED FILES ===\n${untrackedBlock(ch.untracked, cwd)}` : "",
  });
  const job = baseJob(adversarial ? "adversarial-review" : "review", o, prompt, "read-only");
  job.jsonSchema = REVIEW_SCHEMA;
  job.summary = short(`${adversarial ? "Adversarial review" : "Review"} of ${ch.label}${o.text ? ": " + o.text : ""}`, 80);
  await launch(job, o);
}

// ---------- status / result / cancel ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cmdStatus(o) {
  const cwd = process.cwd();
  let id = o.rest[0];
  if (o.flags.wait) {
    const target = id ? loadJob(id) : listJobs().map(refresh).find((j) => inFolder(j, cwd) && inSession(j) && isActive(j));
    if (!target) { console.log("No running Antigravity job to wait for. Read the latest finished one with /antigravity:result."); return; }
    const limit = Number(o.flags["timeout-ms"]) || 240_000;
    const start = Date.now();
    let j = refresh(loadJob(target.id));
    while (j && isActive(j) && Date.now() - start < limit) { await sleep(1000); j = refresh(loadJob(target.id)); }
    if (j && isActive(j)) {
      console.log(`Still ${phaseOf(j)} after ${Math.round((Date.now() - start) / 1000)}s of waiting (job \`${j.id}\`, ${elapsed(j)} total). Run \`/antigravity:status ${j.id} --wait\` again or \`/antigravity:cancel ${j.id}\`.`);
    } else if (j) {
      console.log(render(j));
    }
    return;
  }
  if (id) {
    const j = loadJob(id);
    if (!j) { console.log(`No job \`${id}\`.`); return; }
    refresh(j);
    const { prompt, ...meta } = j;
    console.log(JSON.stringify({ ...meta, phase: phaseOf(j), prompt: short(prompt, 400) }, null, 2));
    return;
  }
  const jobs = listJobs().filter((j) => o.flags.all || inFolder(j, cwd)).slice(0, 15).map(refresh);
  if (!jobs.length) { console.log(o.flags.all ? "No Antigravity jobs yet." : "No Antigravity jobs for this folder. Use --all to see every folder."); return; }
  const rows = ["| Job | Kind | Status | Started | Time | Summary |", "|---|---|---|---|---|---|"];
  for (const j of jobs) {
    rows.push(`| \`${j.id}\` | ${j.kind} | ${phaseOf(j)} | ${(j.startedAt || "").replace("T", " ").slice(0, 16)} | ${elapsed(j)} | ${short(j.summary, 60).replace(/\|/g, "/")} |`);
  }
  const cfg = getConfig(cwd);
  rows.push("", `Review gate: ${cfg.stopReviewGate ? "on" : "off"}. Read a finished job with \`/antigravity:result <job>\`; wait with \`/antigravity:status <job> --wait\`; stop with \`/antigravity:cancel <job>\`.`);
  console.log(rows.join("\n"));
}

function cmdResult(o) {
  const cwd = process.cwd();
  const j = o.rest[0] ? loadJob(o.rest[0])
    : listJobs().map(refresh).find((x) => inFolder(x, cwd) && !isActive(x));
  if (!j) { console.log("No finished Antigravity job found. Check /antigravity:status."); return; }
  refresh(j);
  if (isActive(j)) { console.log(`Job \`${j.id}\` is still ${phaseOf(j)} (${elapsed(j)}).`); return; }
  out(j, o);
}

function cmdCancel(o) {
  const cwd = process.cwd();
  const j = o.rest[0] ? loadJob(o.rest[0])
    : listJobs().map(refresh).find((x) => inFolder(x, cwd) && isActive(x));
  if (!j) { console.log("No running Antigravity job to cancel."); return; }
  killJob(j);
  j.status = "cancelled"; j.endedAt = nowIso();
  j.durationSeconds = (Date.parse(j.endedAt) - Date.parse(j.startedAt)) / 1000; saveJob(j);
  console.log(`Cancelled \`${j.id}\`.`);
}

function cmdResumeCandidate(o) {
  const cwd = process.cwd();
  const prev = listJobs().find((j) => inFolder(j, cwd) && inSession(j) && j.kind === "task" && j.conversationId);
  const r = prev ? { available: true, jobId: prev.id, conversationId: prev.conversationId, summary: prev.summary } : { available: false };
  console.log(o.flags.json ? JSON.stringify(r) : (prev ? `Resumable: ${prev.id} — ${prev.summary}` : "No resumable Antigravity task in this folder."));
}

// ---------- transfer ----------

const PROJECTS_DIR = path.join(os.homedir(), ".claude", "projects");

export function resolveTranscript(cwd, source) {
  const requested = source || process.env[TRANSCRIPT_PATH_ENV];
  if (!requested) throw new Error("Could not identify the current Claude transcript. Retry with --source <path-to-claude-jsonl>.");
  const p = requested === "~" ? os.homedir() : requested.startsWith("~/") ? path.join(os.homedir(), requested.slice(2)) : path.resolve(cwd, requested);
  if (path.extname(p) !== ".jsonl") throw new Error(`Claude session source must be a JSONL file: ${p}`);
  let real, projects;
  try { real = fs.realpathSync(p); projects = fs.realpathSync(PROJECTS_DIR); }
  catch { throw new Error(`Claude session file not found: ${p}`); }
  const rel = path.relative(projects, real);
  if (!rel || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`Only Claude sessions under ${PROJECTS_DIR} can be transferred: ${real}`);
  }
  return real;
}

export function condenseTranscript(file, maxChars = 120_000) {
  const lines = fs.readFileSync(file, "utf8").split("\n");
  const parts = [];
  for (const raw of lines) {
    if (!raw.trim()) continue;
    let e; try { e = JSON.parse(raw); } catch { continue; }
    if ((e.type !== "user" && e.type !== "assistant") || e.isMeta || !e.message) continue;
    const who = e.type === "user" ? "USER" : "CLAUDE";
    const c = e.message.content;
    if (typeof c === "string") { if (c.trim()) parts.push(`${who}: ${c.trim()}`); continue; }
    if (!Array.isArray(c)) continue;
    for (const b of c) {
      if (b.type === "text" && b.text?.trim()) parts.push(`${who}: ${b.text.trim()}`);
      else if (b.type === "tool_use") {
        const i = b.input || {};
        const detail = i.command || i.file_path || i.path || i.pattern || i.description || i.url || "";
        parts.push(`[Claude used ${b.name}${detail ? `: ${short(detail, 160)}` : ""}]`);
      } else if (b.type === "tool_result") {
        const txt = typeof b.content === "string" ? b.content
          : Array.isArray(b.content) ? b.content.filter((x) => x.type === "text").map((x) => x.text).join(" ") : "";
        if (txt.trim()) parts.push(`[result: ${short(txt, 240)}]`);
      }
    }
  }
  let text = parts.join("\n");
  if (text.length > maxChars) text = "[earlier conversation omitted]\n" + text.slice(text.length - maxChars);
  return { text, entries: parts.length };
}

async function cmdTransfer(o) {
  const cwd = process.cwd();
  let file;
  try { file = resolveTranscript(cwd, o.flags.source); }
  catch (e) { console.log(e.message); return; }
  const { text, entries } = condenseTranscript(file);
  if (!entries) { console.log(`The Claude transcript at ${file} has no messages to transfer.`); return; }
  const prompt = fill(loadPrompt("transfer"), { TRANSCRIPT: text, CWD: cwd });
  const job = baseJob("transfer", { ...o, text: "Transfer of the current Claude Code session" }, prompt, "read-only");
  job.source = file;
  saveJob(job); job.workerPid = process.pid; saveJob(job);
  const done = await runJob(job);
  if (done.status !== "completed" || !done.conversationId) { console.log(render(done)); return; }
  console.log([
    "## Claude session transferred to Antigravity",
    `Source: \`${file}\` (${entries} entries condensed)`,
    `Antigravity conversation: \`${done.conversationId}\``,
    "",
    "Continue it in a terminal in this folder:",
    "```bash",
    `cd ${JSON.stringify(cwd)} && agy -r ${done.conversationId}`,
    "```",
    "",
    "Antigravity's read-back of the session:",
    "",
    (done.response || "").replace(/\]\(file:\/\//g, "](").trim(),
  ].join("\n"));
}

// ---------- worker / main ----------

async function cmdWorker(id) {
  const job = loadJob(id);
  if (!job) process.exit(1);
  job.workerPid = process.pid; saveJob(job);
  await runJob(job);
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(SELF);
if (isMain) {
  const [sub, ...rest] = process.argv.slice(2);
  const o = parseArgs(rest);
  try {
    switch (sub) {
      case "setup": await cmdSetup(o); break;
      case "task": await cmdTask(o); break;
      case "review": await cmdReview(o, false); break;
      case "adversarial-review": await cmdReview(o, true); break;
      case "status": await cmdStatus(o); break;
      case "result": cmdResult(o); break;
      case "cancel": cmdCancel(o); break;
      case "transfer": await cmdTransfer(o); break;
      case "task-resume-candidate": cmdResumeCandidate(o); break;
      case "_worker": await cmdWorker(rest[0]); break;
      default:
        console.log("Usage: agy-companion.mjs <setup|task|review|adversarial-review|status|result|cancel|transfer|task-resume-candidate> [args]");
        process.exit(sub ? 2 : 0);
    }
  } catch (e) {
    console.error(`Antigravity companion error: ${e?.message || e}`);
    process.exit(e?.exitCode || 1);
  }
}
