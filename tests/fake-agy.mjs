#!/usr/bin/env node
// Stand-in for the `agy` CLI used by the tests. It echoes the arguments it
// received inside a print-mode JSON result, so tests can assert on them.
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("9.9.9-fake"); process.exit(0); }
if (args[0] === "usage") { console.log("Gemini Models\tWeekly Limit Remaining\t50%\t"); process.exit(0); }
const prompt = args[args.indexOf("-p") + 1] || "";
const delay = Number(process.env.FAKE_AGY_DELAY_MS || 0);
const conv = args.includes("--conversation") ? args[args.indexOf("--conversation") + 1] : "conv-fake-1";
setTimeout(() => {
  const result = {
    conversation_id: conv,
    status: process.env.FAKE_AGY_STATUS || "SUCCESS",
    response: `ARGS=${JSON.stringify(args.filter((a) => a !== prompt))}\nPROMPT_HEAD=${prompt.slice(0, 200)}`,
    duration_seconds: 0.1,
    num_turns: 1,
  };
  if (process.env.FAKE_AGY_DENY) result.denied_actions = [{ action: "command", display_name: "Bash" }];
  console.log(JSON.stringify(result));
}, delay);
