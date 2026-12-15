import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const COMPANION = path.join(here, "..", "plugins", "antigravity", "scripts", "agy-companion.mjs");
const FAKE = path.join(here, "fake-agy.mjs");
fs.chmodSync(FAKE, 0o755);

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agy-plugin-test-"));
  const work = path.join(root, "work");
  fs.mkdirSync(work);
  return { root, work, state: path.join(root, "state") };
}

function run(box, args, extraEnv = {}) {
  const r = spawnSync(process.execPath, [COMPANION, ...args], {
    cwd: box.work, encoding: "utf8",
    env: { ...process.env, AGY_BIN: FAKE, AGY_COMPANION_STATE_DIR: box.state, ...extraEnv },
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("setup reports the CLI, version and sign-in", () => {
  const box = sandbox();
  const r = run(box, ["setup", "--json"]);
  const j = JSON.parse(r.out);
  assert.equal(j.installed, true);
  assert.equal(j.version, "9.9.9-fake");
  assert.equal(j.authenticated, true);
});

test("read-only is the default and passes deny rules", () => {
  const box = sandbox();
  const r = run(box, ["task", "look at the files"]);
  assert.match(r.out, /access: read-only/);
  assert.match(r.out, /write_file\(\/\)/);
  assert.match(r.out, /command\(\*\)/);
});

test("--write maps to accept-edits and --full-access to skip-permissions", () => {
  const box = sandbox();
  assert.match(run(box, ["task", "--write", "edit it"]).out, /accept-edits/);
  const full = run(box, ["task", "--full-access", "run it"]).out;
  assert.match(full, /dangerously-skip-permissions/);
  assert.doesNotMatch(full, /accept-edits/);
});

test("a single quoted argument string is tokenised like slash-command $ARGUMENTS", () => {
  const box = sandbox();
  const r = run(box, ["task", "--model gemini-x --effort high fix the 'login bug'"]);
  assert.match(r.out, /"--model","gemini-x"/);
  assert.match(r.out, /"--effort","high"/);
  assert.match(r.out, /PROMPT_HEAD=fix the login bug/);
});

test("invalid effort is rejected", () => {
  const box = sandbox();
  const r = run(box, ["task", "--effort", "turbo", "x"]);
  assert.equal(r.code, 2);
});

test("--resume-last continues the previous conversation from the same folder", () => {
  const box = sandbox();
  run(box, ["task", "first"]);
  const cand = JSON.parse(run(box, ["task-resume-candidate", "--json"]).out);
  assert.equal(cand.available, true);
  const r = run(box, ["task", "--resume-last", "second"]);
  assert.match(r.out, /"--conversation","conv-fake-1"/);
});

test("denied actions are surfaced with a hint", () => {
  const box = sandbox();
  const r = run(box, ["task", "--write", "do it"], { FAKE_AGY_DENY: "1" });
  assert.match(r.out, /Blocked by the access level/);
  assert.match(r.out, /--full-access/);
});

test("failed agy status is reported as failed", () => {
  const box = sandbox();
  const r = run(box, ["task", "x"], { FAKE_AGY_STATUS: "ERROR" });
  assert.match(r.out, /· failed/);
});

test("background job runs, appears in status, and its result can be read", async () => {
  const box = sandbox();
  const start = run(box, ["task", "--background", "slow job"], { FAKE_AGY_DELAY_MS: "300" });
  const id = start.out.match(/`(agy-[^`]+)`/)[1];
  for (let i = 0; i < 40; i++) {
    const s = JSON.parse(run(box, ["status", id]).out);
    if (s.status === "completed") break;
    await sleep(100);
  }
  assert.match(run(box, ["status"]).out, new RegExp(id));
  assert.match(run(box, ["result", id]).out, /· completed/);
});

test("cancel stops a running background job", async () => {
  const box = sandbox();
  const start = run(box, ["task", "--background", "long job"], { FAKE_AGY_DELAY_MS: "5000" });
  const id = start.out.match(/`(agy-[^`]+)`/)[1];
  await sleep(400);
  assert.match(run(box, ["cancel", id]).out, /Cancelled/);
  assert.equal(JSON.parse(run(box, ["status", id]).out).status, "cancelled");
});

test("review outside git explains what to do instead", () => {
  const box = sandbox();
  const r = run(box, ["review"]);
  assert.match(r.out, /not a git repository/);
});

test("review sends the diff and new files, read-only", () => {
  const box = sandbox();
  const g = (...a) => spawnSync("git", a, { cwd: box.work });
  g("init", "-q");
  fs.writeFileSync(path.join(box.work, "a.py"), "x = 1\n");
  g("add", ".");
  g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
  fs.writeFileSync(path.join(box.work, "a.py"), "x = 2\n");
  fs.writeFileSync(path.join(box.work, "b.py"), "y = 3\n");
  const r = run(box, ["review"]);
  assert.match(r.out, /access: read-only/);
  assert.match(r.out, /PROMPT_HEAD=You are a careful senior code reviewer/);
  const id = r.out.match(/`(agy-[^`]+)`/)[1];
  const job = JSON.parse(fs.readFileSync(path.join(box.state, `${id}.json`), "utf8"));
  assert.match(job.prompt, /a\.py/);
  assert.match(job.prompt, /b\.py \(new file\)/);
});

test("review with nothing changed says so", () => {
  const box = sandbox();
  const g = (...a) => spawnSync("git", a, { cwd: box.work });
  g("init", "-q");
  fs.writeFileSync(path.join(box.work, "a.py"), "x = 1\n");
  g("add", ".");
  g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
  assert.match(run(box, ["review"]).out, /Nothing to review/);
});
