// Shared runtime for the Antigravity companion and its hooks:
// state and config, job records, running `agy` with live progress, rendering.

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PLUGIN_ROOT = path.resolve(SCRIPTS_DIR, "..");
export const SESSION_ID_ENV = "ANTIGRAVITY_COMPANION_SESSION_ID";
export const TRANSCRIPT_PATH_ENV = "ANTIGRAVITY_COMPANION_TRANSCRIPT_PATH";
export const STATE_BASE = process.env.AGY_COMPANION_STATE_DIR
  || path.join(os.homedir(), ".claude", "antigravity-companion");
export const JOBS_DIR = path.join(STATE_BASE, "jobs");
export const CONFIG_DIR = path.join(STATE_BASE, "config");
export const LOGS_DIR = path.join(STATE_BASE, "logs");
export const MAX_PROMPT_CHARS = 200_000;
export const EFFORTS = new Set(["none", "low", "medium", "high", "xhigh", "max"]);
// Short model names, like the Codex plugin's "spark". A level suffix is
// optional: hydrogen-xhigh, opus-low. Anything else passes through unchanged.
export const MODEL_FAMILIES = {
  neon: { id: (l) => `gemini-4-neon-${l}`, level: "high", levels: ["low", "medium", "high", "xhigh"] },
  carbon: { id: (l) => `gemini-4-carbon-${l}`, level: "high", levels: ["low", "medium", "high"] },
  hydrogen: { id: (l) => `gemini-4-hydrogen-${l}`, level: "high", levels: ["low", "medium", "high", "xhigh"] },
  opus: { id: (l) => `claude-opus-5-5-${l}`, level: "high", levels: ["low", "medium", "high"] },
  sonnet: { id: (l) => `claude-sonnet-5-5-${l}`, level: "medium", levels: ["low", "medium"] },
};
export function resolveModel(name) {
  if (!name) return null;
  const m = String(name).trim().toLowerCase().match(/^([a-z]+)(?:-(low|medium|high|xhigh))?$/);
  const fam = m && MODEL_FAMILIES[m[1]];
  if (!fam) return String(name).trim();
  const level = m[2] || fam.level;
  if (!fam.levels.includes(level)) {
    const e = new Error(`"${name}" is not available. ${m[1]} levels: ${fam.levels.join(", ")}.`);
    e.exitCode = 2; throw e;
  }
  return fam.id(level);
}

export const READ_ONLY_SETTINGS = JSON.stringify({ permissions: { deny: ["write_file(/)", "command(*)"] } });

// ---------- small helpers ----------

export const short = (s, n = 70) => {
  s = String(s || "").replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
};
export const nowIso = () => new Date().toISOString();
export const sessionId = () => process.env[SESSION_ID_ENV] || null;

export function tokenize(str) {
  const out = [];
  let cur = "", q = null, has = false;
  for (const ch of str) {
    if (q) { if (ch === q) q = null; else cur += ch; }
    else if (ch === '"' || ch === "'") { q = ch; has = true; }
    else if (/\s/.test(ch)) { if (cur || has) out.push(cur); cur = ""; has = false; }
    else cur += ch;
  }
  if (cur || has) out.push(cur);
  return out;
}

const VALUED = new Set(["--model", "--effort", "--base", "--scope", "--timeout", "--cwd", "--timeout-ms", "--source", "--kind"]);
export function parseArgs(argv) {
  const toks = argv.length === 1 ? tokenize(argv[0]) : argv.filter((a) => a !== "");
  const o = { flags: {}, rest: [] };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (VALUED.has(t)) { o.flags[t.slice(2)] = toks[++i]; continue; }
    if (/^--[a-z-]+$/.test(t)) { o.flags[t.slice(2)] = true; continue; }
    o.rest.push(t);
  }
  o.text = o.rest.join(" ").trim();
  return o;
}

export function findAgy() {
  if (process.env.AGY_BIN && fs.existsSync(process.env.AGY_BIN)) return process.env.AGY_BIN;
  const w = spawnSync("/bin/sh", ["-lc", "command -v agy"], { encoding: "utf8" });
  const p = (w.stdout || "").trim();
  if (p && fs.existsSync(p)) return p;
  const fallback = path.join(os.homedir(), ".local", "bin", "agy");
  return fs.existsSync(fallback) ? fallback : null;
}

export function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

export function workspaceRoot(cwd) {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : path.resolve(cwd);
}

// ---------- config (per workspace) ----------

const configFile = (cwd) => {
  const root = workspaceRoot(cwd);
  const h = crypto.createHash("sha1").update(root).digest("hex").slice(0, 16);
  return path.join(CONFIG_DIR, `${h}.json`);
};
export function getConfig(cwd) {
  try { return { stopReviewGate: false, ...JSON.parse(fs.readFileSync(configFile(cwd), "utf8")) }; }
  catch { return { stopReviewGate: false }; }
}
export function setConfig(cwd, key, value) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  const c = getConfig(cwd);
  c[key] = value; c.workspace = workspaceRoot(cwd);
  fs.writeFileSync(configFile(cwd), JSON.stringify(c, null, 2));
  return c;
}

// ---------- jobs ----------

const jobFile = (id) => path.join(JOBS_DIR, `${id}.json`);
export function saveJob(job) {
  fs.mkdirSync(JOBS_DIR, { recursive: true });
  const tmp = `${jobFile(job.id)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(job, null, 2));
  fs.renameSync(tmp, jobFile(job.id));
}
export function loadJob(id) {
  try { return JSON.parse(fs.readFileSync(jobFile(id), "utf8")); } catch { return null; }
}
export function deleteJob(id) {
  try { fs.unlinkSync(jobFile(id)); } catch { /* gone */ }
  try { fs.unlinkSync(path.join(LOGS_DIR, `${id}.log`)); } catch { /* none */ }
}
export function listJobs() {
  fs.mkdirSync(JOBS_DIR, { recursive: true });
  return fs.readdirSync(JOBS_DIR).filter((f) => f.endsWith(".json"))
    .map((f) => loadJob(f.slice(0, -5))).filter(Boolean)
    .sort((a, b) => (b.startedAt || "").localeCompare(a.startedAt || ""));
}
export function newId() {
  const d = nowIso().replace(/[-:T]/g, "").slice(0, 14);
  return `agy-${d}-${crypto.randomBytes(2).toString("hex")}`;
}
export const isActive = (j) => j.status === "running" || j.status === "queued";
export function refresh(job) {
  if (isActive(job) && !alive(job.workerPid) && !alive(job.agyPid)) {
    job.status = "lost";
    job.error = job.error || "Process ended without recording a result.";
    saveJob(job);
  }
  return job;
}
export const elapsed = (j) => j.durationSeconds != null ? `${Math.round(j.durationSeconds)}s`
  : j.startedAt ? `${Math.round((Date.now() - Date.parse(j.startedAt)) / 1000)}s` : "";
export function phaseOf(j) {
  if (!isActive(j)) return j.status;
  const p = j.progress;
  if (!p) return j.status;
  return `${j.status} · step ${p.step}${p.current ? ` · ${p.current}` : ""}`;
}

export function killJob(j) {
  for (const pid of [j.agyPid, j.workerPid]) {
    if (pid && pid !== process.pid && alive(pid)) { try { process.kill(pid, "SIGTERM"); } catch { /* ignore */ } }
  }
}

// ---------- running agy ----------

export function agyArgs(job) {
  const a = ["-p", job.prompt, "--output-format", "stream-json", "--print-timeout", `${job.timeout || 0}s`];
  if (job.model) a.push("--model", job.model);
  if (job.logFile) a.push("--log-file", job.logFile);
  if (job.effort) a.push("--effort", job.effort);
  if (job.resumeConversation) a.push("--conversation", job.resumeConversation);
  if (job.jsonSchema) a.push("--json-schema", job.jsonSchema);
  if (job.access === "read-only") a.push("--settings", READ_ONLY_SETTINGS);
  else if (job.access === "write") a.push("--mode", "accept-edits");
  else if (job.access === "full") a.push("--dangerously-skip-permissions");
  return a;
}

// agy does not report the model in its output; its per-run log does.
export function modelFromLog(file) {
  try {
    const txt = fs.readFileSync(file, "utf8");
    const all = [...txt.matchAll(/selected model override to backend: label="([^"]+)"/g)];
    return all.length ? all[all.length - 1][1] : null;
  } catch { return null; }
}

function describeStep(u) {
  if (u.step_type === "tool") return u.tool_name || "tool";
  if (u.step_type === "agent_response") return "thinking/writing";
  return u.step_type || "";
}

function applyResult(job, r) {
  job.conversationId = r.conversation_id || job.conversationId;
  job.response = r.response || "";
  job.structured = r.structured_output ?? null;
  job.usage = r.usage;
  job.durationSeconds = r.duration_seconds;
  job.deniedActions = r.denied_actions || [];
  job.status = r.status === "SUCCESS" ? "completed" : "failed";
  if (r.status !== "SUCCESS") job.error = r.error || r.status;
}

export function runJob(job) {
  return new Promise((resolve) => {
    const bin = findAgy();
    if (!bin) {
      Object.assign(job, { status: "failed", error: "agy CLI not found. Run /antigravity:setup.", endedAt: nowIso() });
      saveJob(job); return resolve(job);
    }
    fs.mkdirSync(LOGS_DIR, { recursive: true });
    job.logFile = path.join(LOGS_DIR, `${job.id}.log`);
    const child = spawn(bin, agyArgs(job), { cwd: job.cwd, stdio: ["ignore", "pipe", "pipe"] });
    job.status = "running"; job.agyPid = child.pid;
    job.progress = { step: 0, current: "starting", toolsUsed: [], updatedAt: nowIso() };
    saveJob(job);
    let buf = "", err = "", result = null, lastSave = 0;
    const notes = [];
    const onLine = (line) => {
      const t = line.trim(); if (!t) return;
      let ev = null;
      if (t.startsWith("{")) { try { ev = JSON.parse(t); } catch { /* not json */ } }
      if (!ev) { notes.push(t); return; }
      if (ev.event === "init") { job.conversationId = ev.conversation_id; }
      else if (ev.event === "step_update" && ev.step_update) {
        const u = ev.step_update;
        job.progress.step = Math.max(job.progress.step, u.step_index ?? 0);
        job.progress.current = u.state === "ACTIVE" ? describeStep(u) : "thinking";
        if (u.step_type === "tool" && u.state === "DONE" && u.tool_name) {
          job.progress.toolsUsed.push(u.tool_name);
          if (job.progress.toolsUsed.length > 50) job.progress.toolsUsed.shift();
        }
        job.progress.updatedAt = nowIso();
        if (Date.now() - lastSave > 1000) {
          lastSave = Date.now();
          const latest = loadJob(job.id);
          if (latest?.status !== "cancelled") saveJob(job);
        }
      } else if (ev.event === "result" && ev.result) { result = ev.result; }
      else if (ev.conversation_id && ev.status) { result = ev; } // plain json fallback
    };
    child.stdout.on("data", (d) => {
      buf += d; let i;
      while ((i = buf.indexOf("\n")) >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
    });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code, signal) => {
      if (buf) onLine(buf);
      const latest = loadJob(job.id) || job;
      if (latest.status === "cancelled") return resolve(latest);
      job.endedAt = nowIso();
      job.notes = [...notes, ...err.split("\n").map((s) => s.trim()).filter((s) => s && !/^[IWE]\d{4} /.test(s))].slice(0, 20);
      if (result) applyResult(job, result);
      else {
        job.status = "failed";
        job.error = `agy exited (code ${code}${signal ? ", signal " + signal : ""}) without a result.`;
      }
      job.modelLabel = modelFromLog(job.logFile) || job.modelLabel || null;
      if (job.status === "completed") { try { fs.unlinkSync(job.logFile); } catch { /* none */ } job.logFile = null; }
      if (job.durationSeconds == null) job.durationSeconds = (Date.parse(job.endedAt) - Date.parse(job.startedAt)) / 1000;
      job.progress.current = null;
      saveJob(job); resolve(job);
    });
  });
}

// ---------- rendering ----------

const SEV_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };
export function renderStructuredReview(s) {
  const lines = [];
  const verdict = s.verdict === "approve" ? "Approve" : "Needs attention";
  lines.push(`**Verdict:** ${verdict}`, "", s.summary || "");
  const f = [...(s.findings || [])].sort((a, b) => (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9));
  if (f.length) {
    lines.push("", "### Findings");
    f.forEach((x, i) => {
      const loc = x.file ? ` — \`${x.file}${x.line_start ? `:${x.line_start}${x.line_end && x.line_end !== x.line_start ? `-${x.line_end}` : ""}` : ""}\`` : "";
      const conf = typeof x.confidence === "number" ? ` (confidence ${Math.round(x.confidence * 100)}%)` : "";
      lines.push("", `${i + 1}. **[${x.severity}] ${x.title}**${loc}${conf}`, `   ${x.body}`);
      if (x.recommendation) lines.push(`   **Fix:** ${x.recommendation}`);
    });
  } else {
    lines.push("", "No material findings.");
  }
  if (s.next_steps?.length) lines.push("", "### Next steps", ...s.next_steps.map((n) => `- ${n}`));
  return lines.join("\n");
}

export function render(job) {
  const head = `## Antigravity ${job.kind} · ${job.status}\n` +
    `Job \`${job.id}\` · ${elapsed(job)} · access: ${job.access}` +
    (job.modelLabel ? ` · model: ${job.modelLabel}${job.model ? ` (\`${job.model}\`)` : " (Antigravity default)"}` : job.model ? ` · model: \`${job.model}\`` : "") +
    (job.effort ? ` · effort: ${job.effort}` : "");
  const body = job.structured && job.kind.includes("review")
    ? renderStructuredReview(job.structured)
    : (job.response || "").replace(/\]\(file:\/\//g, "](").trim();
  const parts = [head, "", body || (job.error ? `**Error:** ${job.error}` : "_(Antigravity returned no text.)_")];
  if (job.error && body) parts.push("", `**Error:** ${job.error}`);
  if (job.deniedActions?.length) {
    const names = job.deniedActions.map((d) => `${d.action}${d.display_name ? ` (${d.display_name})` : ""}`).join(", ");
    parts.push("", `**Blocked by the access level:** ${names}.` +
      (job.access === "full" ? "" : " Re-run with `--write` for file edits inside this folder or `--full-access` for terminal commands, if you trust the task."));
  }
  const notes = (job.notes || []).filter((n) => !/headless mode cannot prompt/.test(n));
  if (notes.length) parts.push("", "Notes from agy:", ...notes.map((n) => `> ${short(n, 300)}`));
  if (job.conversationId) parts.push("", `Conversation: \`${job.conversationId}\` · continue with \`/antigravity:rescue --resume …\` or \`agy -r ${job.conversationId}\``);
  return parts.join("\n");
}

export function baseJob(kind, o, prompt, access) {
  if (o.flags.effort && !EFFORTS.has(o.flags.effort)) {
    const e = new Error(`Unknown effort "${o.flags.effort}". Use one of: ${[...EFFORTS].join(", ")}.`);
    e.exitCode = 2; throw e;
  }
  if (prompt.length > MAX_PROMPT_CHARS) prompt = prompt.slice(0, MAX_PROMPT_CHARS) + "\n\n[Input truncated by the companion at 200k characters.]";
  return {
    id: newId(), kind, cwd: o.flags.cwd ? path.resolve(o.flags.cwd) : process.cwd(),
    sessionId: sessionId(),
    prompt, summary: short(o.text || kind, 80), access,
    model: resolveModel(o.flags.model), modelRequested: o.flags.model || null, effort: o.flags.effort || null,
    timeout: Number(o.flags.timeout) || 0,
    status: "queued", startedAt: nowIso(),
  };
}
