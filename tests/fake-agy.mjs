#!/usr/bin/env node
// Stand-in for the `agy` CLI used by the tests. It mimics print mode in json
// and stream-json formats and echoes the arguments it received, so tests can
// assert on them. Behaviour is steered with FAKE_AGY_* environment variables.
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("9.9.9-fake"); process.exit(0); }
if (args[0] === "usage") { console.log("Gemini Models\tWeekly Limit Remaining\t50%\t"); process.exit(0); }

const prompt = args[args.indexOf("-p") + 1] || "";
const fmt = args.includes("--output-format") ? args[args.indexOf("--output-format") + 1] : "text";
const delay = Number(process.env.FAKE_AGY_DELAY_MS || 0);
const conv = args.includes("--conversation") ? args[args.indexOf("--conversation") + 1] : "conv-fake-1";
const echo = `ARGS=${JSON.stringify(args.filter((a) => a !== prompt))}\nPROMPT_HEAD=${prompt.slice(0, 200)}`;
const response = process.env.FAKE_AGY_RESPONSE ? `${process.env.FAKE_AGY_RESPONSE}\n${echo}` : echo;

const result = {
  conversation_id: conv,
  status: process.env.FAKE_AGY_STATUS || "SUCCESS",
  response,
  duration_seconds: 0.1,
  num_turns: 1,
};
if (args.includes("--json-schema")) {
  result.structured_output = process.env.FAKE_AGY_STRUCTURED ? JSON.parse(process.env.FAKE_AGY_STRUCTURED) : {
    verdict: "needs-attention",
    summary: "One risky change.",
    findings: [
      { severity: "low", title: "Minor naming", body: "Unclear name.", file: "a.py", line_start: 1, line_end: 1, confidence: 0.4, recommendation: "Rename." },
      { severity: "high", title: "Division by zero", body: "avg([]) crashes.", file: "calc.py", line_start: 4, line_end: 5, confidence: 0.9, recommendation: "Guard empty input." },
    ],
    next_steps: ["Fix the high finding."],
  };
}
if (process.env.FAKE_AGY_DENY) result.denied_actions = [{ action: "command", display_name: "Bash" }];

// Like real agy, the per-run log names the model; the output does not.
if (args.includes("--log-file")) {
  const model = args.includes("--model") ? args[args.indexOf("--model") + 1] : null;
  const label = model ? `Fake ${model}` : "Fake Default (High)";
  (await import("node:fs")).writeFileSync(args[args.indexOf("--log-file") + 1],
    `I1215 00:00:00.000000 1 model_config_manager.go:379] Propagating selected model override to backend: label="${label}"\n`);
}

const emit = (o) => process.stdout.write(JSON.stringify(o) + "\n");

if (fmt === "stream-json") {
  emit({ event: "init", conversation_id: conv, init: { cwd: process.cwd() } });
  emit({ event: "step_update", step_update: { conversation_id: conv, step_index: 1, state: "ACTIVE", step_type: "tool", tool_name: "read_file" } });
  setTimeout(() => {
    emit({ event: "step_update", step_update: { conversation_id: conv, step_index: 1, state: "DONE", step_type: "tool", tool_name: "read_file" } });
    emit({ event: "result", result });
  }, delay);
} else {
  setTimeout(() => emit(result), delay);
}
