import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.join(here, "..", "plugins", "antigravity", "scripts");
const COMPANION = path.join(SCRIPTS, "agy-companion.mjs");
const LIFECYCLE = path.join(SCRIPTS, "session-lifecycle-hook.mjs");
const GATE = path.join(SCRIPTS, "stop-review-gate-hook.mjs");
const FAKE = path.join(here, "fake-agy.mjs");
fs.chmodSync(FAKE, 0o755);

function sandbox() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agy-plugin-test-")));
  const work = path.join(root, "work");
  fs.mkdirSync(work);
  return { root, work, state: path.join(root, "state"), home: path.join(root, "home") };
}

function envFor(box, extra = {}) {
  return { ...process.env, AGY_BIN: FAKE, AGY_COMPANION_STATE_DIR: box.state, ANTIGRAVITY_COMPANION_SESSION_ID: "", ...extra };
}

function run(box, args, extraEnv = {}, input) {
  const r = spawnSync(process.execPath, [COMPANION, ...args], { cwd: box.work, encoding: "utf8", env: envFor(box, extraEnv), input });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function hook(box, script, args, input, extraEnv = {}) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: box.work, encoding: "utf8", env: envFor(box, extraEnv), input: JSON.stringify(input) });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const idOf = (s) => s.match(/`(agy-[^`]+)`/)[1];
const jobJson = (box, id) => JSON.parse(fs.readFileSync(path.join(box.state, "jobs", `${id}.json`), "utf8"));

function gitRepo(box, files = { "a.py": "x = 1\n" }) {
  const g = (...a) => spawnSync("git", a, { cwd: box.work });
  g("init", "-q");
  for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(box.work, f), c);
  g("add", ".");
  g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
}

// ---------- setup ----------

test("setup reports the CLI, version, sign-in and gate state", () => {
  const box = sandbox();
  const j = JSON.parse(run(box, ["setup", "--json"]).out);
  assert.equal(j.installed, true);
  assert.equal(j.version, "9.9.9-fake");
  assert.equal(j.authenticated, true);
  assert.equal(j.reviewGateEnabled, false);
});

test("setup toggles the review gate per workspace", () => {
  const box = sandbox();
  assert.match(run(box, ["setup", "--enable-review-gate"]).out, /review gate for this workspace: \*\*on\*\*/);
  assert.equal(JSON.parse(run(box, ["setup", "--json"]).out).reviewGateEnabled, true);
  run(box, ["setup", "--disable-review-gate"]);
  assert.equal(JSON.parse(run(box, ["setup", "--json"]).out).reviewGateEnabled, false);
  assert.equal(run(box, ["setup", "--enable-review-gate", "--disable-review-gate"]).code, 2);
});

// ---------- task ----------

test("read-only is the default and passes deny rules", () => {
  const box = sandbox();
  const r = run(box, ["task", "look at the files"]);
  assert.match(r.out, /access: read-only/);
  assert.match(r.out, /write_file\(\/\)/);
  assert.match(r.out, /command\(\*\)/);
  assert.match(r.out, /stream-json/);
});

test("--write maps to accept-edits and --full-access to skip-permissions", () => {
  const box = sandbox();
  assert.match(run(box, ["task", "--write", "edit it"]).out, /accept-edits/);
  const full = run(box, ["task", "--full-access", "run it"]).out;
  assert.match(full, /dangerously-skip-permissions/);
  assert.doesNotMatch(full, /accept-edits/);
});

test("a single argument string is tokenised like slash-command $ARGUMENTS", () => {
  const box = sandbox();
  const r = run(box, ["task", "--model gemini-x --effort high fix the 'login bug'"]);
  assert.match(r.out, /"--model","gemini-x"/);
  assert.match(r.out, /"--effort","high"/);
  assert.match(r.out, /PROMPT_HEAD=fix the login bug/);
});

test("the model that answered is shown, default or chosen", () => {
  const box = sandbox();
  const d = run(box, ["task", "x"]);
  assert.match(d.out, /model: Fake Default \(High\) \(Antigravity default\)/);
  const c = run(box, ["task", "--model", "gemini-x", "x"]);
  assert.match(c.out, /model: Fake gemini-x \(`gemini-x`\)/);
  const j = jobJson(box, idOf(c.out));
  assert.equal(j.modelLabel, "Fake gemini-x");
  assert.equal(j.logFile, null, "log is removed after a successful run");
});

test("short model names expand to full ids", () => {
  const box = sandbox();
  const cases = {
    neon: "gemini-4-neon-high", "hydrogen-xhigh": "gemini-4-hydrogen-xhigh", carbon: "gemini-4-carbon-high",
    opus: "claude-opus-5-5-high", "opus-low": "claude-opus-5-5-low", sonnet: "claude-sonnet-5-5-medium",
    "gemini-pro-orchestrator": "gemini-pro-orchestrator",
  };
  for (const [alias, id] of Object.entries(cases)) {
    assert.match(run(box, ["task", "--model", alias, "x"]).out, new RegExp(`"--model","${id}"`), alias);
  }
});

test("an unavailable level for a short name is rejected", () => {
  const r = run(sandbox(), ["task", "--model", "sonnet-xhigh", "x"]);
  assert.equal(r.code, 2);
  assert.match(r.err, /sonnet levels: low, medium/);
});

test("invalid effort is rejected", () => {
  assert.equal(run(sandbox(), ["task", "--effort", "turbo", "x"]).code, 2);
});

test("--json prints machine-readable output with rawOutput", () => {
  const box = sandbox();
  const j = JSON.parse(run(box, ["task", "--json", "x"]).out);
  assert.equal(j.status, "completed");
  assert.match(j.rawOutput, /PROMPT_HEAD=x/);
  assert.equal(j.prompt, undefined);
});

test("progress from the stream is recorded on the job", () => {
  const box = sandbox();
  const r = run(box, ["task", "x"]);
  const j = jobJson(box, idOf(r.out));
  assert.deepEqual(j.progress.toolsUsed, ["read_file"]);
  assert.equal(j.conversationId, "conv-fake-1");
});

test("--resume-last continues the previous conversation from the same folder", () => {
  const box = sandbox();
  run(box, ["task", "first"]);
  assert.equal(JSON.parse(run(box, ["task-resume-candidate", "--json"]).out).available, true);
  assert.match(run(box, ["task", "--resume-last", "second"]).out, /"--conversation","conv-fake-1"/);
});

test("resume candidates are limited to the current Claude session", () => {
  const box = sandbox();
  run(box, ["task", "first"], { ANTIGRAVITY_COMPANION_SESSION_ID: "s1" });
  assert.equal(JSON.parse(run(box, ["task-resume-candidate", "--json"], { ANTIGRAVITY_COMPANION_SESSION_ID: "s2" }).out).available, false);
  assert.equal(JSON.parse(run(box, ["task-resume-candidate", "--json"], { ANTIGRAVITY_COMPANION_SESSION_ID: "s1" }).out).available, true);
});

test("denied actions are surfaced with a hint", () => {
  const r = run(sandbox(), ["task", "--write", "do it"], { FAKE_AGY_DENY: "1" });
  assert.match(r.out, /Blocked by the access level/);
  assert.match(r.out, /--full-access/);
});

test("failed agy status is reported as failed", () => {
  assert.match(run(sandbox(), ["task", "x"], { FAKE_AGY_STATUS: "ERROR" }).out, /· failed/);
});

// ---------- background, status, wait, cancel ----------

test("background job shows live progress, then finishes and can be read", async () => {
  const box = sandbox();
  const id = idOf(run(box, ["task", "--background", "slow job"], { FAKE_AGY_DELAY_MS: "1500" }).out);
  let sawProgress = false;
  for (let i = 0; i < 40; i++) {
    const s = JSON.parse(run(box, ["status", id]).out);
    if (/step 1 · read_file/.test(s.phase)) sawProgress = true;
    if (s.status === "completed") break;
    await sleep(100);
  }
  assert.ok(sawProgress, "expected a running phase with the active tool");
  assert.match(run(box, ["status"]).out, new RegExp(id));
  assert.match(run(box, ["result", id]).out, /· completed/);
});

test("status --wait blocks until the job finishes", () => {
  const box = sandbox();
  const id = idOf(run(box, ["task", "--background", "job"], { FAKE_AGY_DELAY_MS: "800" }).out);
  const r = run(box, ["status", id, "--wait", "--timeout-ms", "20000"]);
  assert.match(r.out, /· completed/);
});

test("status --wait gives up after the timeout", () => {
  const box = sandbox();
  const id = idOf(run(box, ["task", "--background", "job"], { FAKE_AGY_DELAY_MS: "8000" }).out);
  const r = run(box, ["status", id, "--wait", "--timeout-ms", "1500"]);
  assert.match(r.out, /Still running/);
  run(box, ["cancel", id]);
});

test("cancel stops a running background job", async () => {
  const box = sandbox();
  const id = idOf(run(box, ["task", "--background", "long job"], { FAKE_AGY_DELAY_MS: "5000" }).out);
  await sleep(400);
  assert.match(run(box, ["cancel", id]).out, /Cancelled/);
  assert.equal(JSON.parse(run(box, ["status", id]).out).status, "cancelled");
});

// ---------- review ----------

test("review outside git explains what to do instead", () => {
  assert.match(run(sandbox(), ["review"]).out, /not a git repository/);
});

test("review with nothing changed says so", () => {
  const box = sandbox();
  gitRepo(box);
  assert.match(run(box, ["review"]).out, /Nothing to review/);
});

test("review is read-only, uses the schema, and renders structured findings by severity", () => {
  const box = sandbox();
  gitRepo(box);
  fs.writeFileSync(path.join(box.work, "a.py"), "x = 2\n");
  fs.writeFileSync(path.join(box.work, "b.py"), "y = 3\n");
  const r = run(box, ["review"]);
  assert.match(r.out, /access: read-only/);
  assert.match(r.out, /\*\*Verdict:\*\* Needs attention/);
  assert.ok(r.out.indexOf("[high] Division by zero") < r.out.indexOf("[low] Minor naming"), "high before low");
  assert.match(r.out, /`calc\.py:4-5`/);
  assert.match(r.out, /confidence 90%/);
  const j = jobJson(box, idOf(r.out));
  assert.match(j.prompt, /a\.py/);
  assert.match(j.prompt, /b\.py \(new file\)/);
  assert.match(j.jsonSchema, /review-output\.schema\.json$/);
});

test("adversarial review uses the challenge prompt and keeps focus text", () => {
  const box = sandbox();
  gitRepo(box);
  fs.writeFileSync(path.join(box.work, "a.py"), "x = 2\n");
  const r = run(box, ["adversarial-review", "is caching right here?"]);
  const j = jobJson(box, idOf(r.out));
  assert.match(j.prompt, /skeptical principal engineer/);
  assert.match(j.prompt, /is caching right here\?/);
});

// ---------- session lifecycle hook ----------

test("SessionStart exports the session id and transcript path", () => {
  const box = sandbox();
  const envFile = path.join(box.root, "env.sh");
  fs.writeFileSync(envFile, "");
  hook(box, LIFECYCLE, ["SessionStart"], { session_id: "abc", transcript_path: "/x/y.jsonl" }, { CLAUDE_ENV_FILE: envFile });
  const env = fs.readFileSync(envFile, "utf8");
  assert.match(env, /ANTIGRAVITY_COMPANION_SESSION_ID='abc'/);
  assert.match(env, /ANTIGRAVITY_COMPANION_TRANSCRIPT_PATH='\/x\/y\.jsonl'/);
});

test("SessionEnd stops and removes only that session's jobs", async () => {
  const box = sandbox();
  const keep = idOf(run(box, ["task", "other session"], { ANTIGRAVITY_COMPANION_SESSION_ID: "s-other" }).out);
  const done = idOf(run(box, ["task", "mine"], { ANTIGRAVITY_COMPANION_SESSION_ID: "s-end" }).out);
  const bg = idOf(run(box, ["task", "--background", "mine bg"], { ANTIGRAVITY_COMPANION_SESSION_ID: "s-end", FAKE_AGY_DELAY_MS: "8000" }).out);
  await sleep(400);
  const pid = jobJson(box, bg).agyPid;
  hook(box, LIFECYCLE, ["SessionEnd"], { session_id: "s-end" });
  await sleep(300);
  const jobsDir = path.join(box.state, "jobs");
  assert.ok(fs.existsSync(path.join(jobsDir, `${keep}.json`)));
  assert.ok(!fs.existsSync(path.join(jobsDir, `${done}.json`)));
  assert.ok(!fs.existsSync(path.join(jobsDir, `${bg}.json`)));
  assert.throws(() => process.kill(pid, 0), "background agy process should be stopped");
});

// ---------- stop review gate ----------

test("gate off: the Stop hook does nothing", () => {
  const box = sandbox();
  const r = hook(box, GATE, [], { cwd: box.work, last_assistant_message: "Edited files." });
  assert.equal(r.out.trim(), "");
});

test("gate on: ALLOW lets Claude stop", () => {
  const box = sandbox();
  gitRepo(box);
  run(box, ["setup", "--enable-review-gate"]);
  const r = hook(box, GATE, [], { cwd: box.work, last_assistant_message: "Status only." }, { FAKE_AGY_RESPONSE: "ALLOW: no edits" });
  assert.equal(r.out.trim(), "");
});

test("gate on: BLOCK returns a block decision with the reason", () => {
  const box = sandbox();
  gitRepo(box);
  fs.writeFileSync(path.join(box.work, "a.py"), "x = 1/0\n");
  run(box, ["setup", "--enable-review-gate"]);
  const r = hook(box, GATE, [], { cwd: box.work, last_assistant_message: "Changed a.py." }, { FAKE_AGY_RESPONSE: "BLOCK: a.py divides by zero" });
  const d = JSON.parse(r.out);
  assert.equal(d.decision, "block");
  assert.match(d.reason, /a\.py divides by zero/);
});

test("gate on: an unexpected answer blocks with guidance", () => {
  const box = sandbox();
  run(box, ["setup", "--enable-review-gate"]);
  const r = hook(box, GATE, [], { cwd: box.work, last_assistant_message: "x" }, { FAKE_AGY_RESPONSE: "Looks fine to me" });
  assert.match(JSON.parse(r.out).reason, /unexpected answer/);
});

test("gate prompt carries Claude's last message and the change list", () => {
  const box = sandbox();
  gitRepo(box);
  fs.writeFileSync(path.join(box.work, "a.py"), "x = 9\n");
  run(box, ["setup", "--enable-review-gate"]);
  hook(box, GATE, [], { cwd: box.work, last_assistant_message: "I updated a.py." }, { FAKE_AGY_RESPONSE: "ALLOW: fine" });
  const files = fs.readdirSync(path.join(box.state, "jobs"));
  const j = JSON.parse(fs.readFileSync(path.join(box.state, "jobs", files[0]), "utf8"));
  assert.equal(j.kind, "stop-review");
  assert.equal(j.access, "read-only");
  assert.match(j.prompt, /I updated a\.py\./);
  assert.match(j.prompt, /M a\.py/);
});

// ---------- transfer ----------

function fakeTranscript(box) {
  const dir = path.join(box.home, ".claude", "projects", "proj");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "session.jsonl");
  const lines = [
    { type: "user", message: { role: "user", content: "Please fix the export bug in report.py" } },
    { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Looking at report.py now." }, { type: "tool_use", name: "Read", input: { file_path: "/w/report.py" } }] } },
    { type: "user", message: { role: "user", content: [{ type: "tool_result", content: "def export(): ..." }] } },
    { type: "user", isMeta: true, message: { role: "user", content: "meta noise" } },
    { type: "system", content: "ignored" },
  ];
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n"));
  return file;
}

test("transfer condenses the Claude transcript into a new Antigravity conversation", () => {
  const box = sandbox();
  const file = fakeTranscript(box);
  const r = run(box, ["transfer"], { HOME: box.home, ANTIGRAVITY_COMPANION_TRANSCRIPT_PATH: file });
  assert.match(r.out, /Claude session transferred to Antigravity/);
  assert.match(r.out, /agy -r conv-fake-1/);
  const j = jobJson(box, fs.readdirSync(path.join(box.state, "jobs"))[0].slice(0, -5));
  assert.equal(j.access, "read-only");
  assert.match(j.prompt, /USER: Please fix the export bug/);
  assert.match(j.prompt, /\[Claude used Read: \/w\/report\.py\]/);
  assert.match(j.prompt, /\[result: def export\(\): \.\.\.\]/);
  assert.doesNotMatch(j.prompt, /meta noise/);
});

test("transfer refuses files outside ~/.claude/projects and explains missing transcript", () => {
  const box = sandbox();
  fakeTranscript(box);
  const outside = path.join(box.root, "x.jsonl");
  fs.writeFileSync(outside, "{}");
  assert.match(run(box, ["transfer", "--source", outside], { HOME: box.home }).out, /Only Claude sessions under/);
  assert.match(run(box, ["transfer"], { HOME: box.home, ANTIGRAVITY_COMPANION_TRANSCRIPT_PATH: "" }).out, /--source/);
});
