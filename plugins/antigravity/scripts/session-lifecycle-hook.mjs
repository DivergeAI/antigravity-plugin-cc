#!/usr/bin/env node
// SessionStart: exports the Claude session id and transcript path so jobs are
// tagged with their session and /antigravity:transfer can find the transcript.
// SessionEnd: stops this session's running Antigravity jobs and removes its
// job records, so state does not pile up across sessions.

import fs from "node:fs";
import { SESSION_ID_ENV, TRANSCRIPT_PATH_ENV, listJobs, isActive, killJob, deleteJob } from "./lib/core.mjs";

function readInput() {
  try { const raw = fs.readFileSync(0, "utf8").trim(); return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}
const q = (v) => `'${String(v).replace(/'/g, `'"'"'`)}'`;
function exportVar(name, value) {
  if (!process.env.CLAUDE_ENV_FILE || value == null || value === "") return;
  fs.appendFileSync(process.env.CLAUDE_ENV_FILE, `export ${name}=${q(value)}\n`, "utf8");
}

const input = readInput();
const event = process.argv[2] || input.hook_event_name || "";

try {
  if (event === "SessionStart") {
    exportVar(SESSION_ID_ENV, input.session_id);
    exportVar(TRANSCRIPT_PATH_ENV, input.transcript_path);
  } else if (event === "SessionEnd") {
    const sid = input.session_id || process.env[SESSION_ID_ENV];
    if (sid) {
      for (const j of listJobs().filter((x) => x.sessionId === sid)) {
        if (isActive(j)) killJob(j);
        deleteJob(j.id);
      }
    }
  }
} catch (e) {
  process.stderr.write(`${e?.message || e}\n`);
  process.exit(1);
}
