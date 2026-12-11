// Stand-in for `agy`, used by the tests. It reads one stream-json user event
// from stdin and prints init, step_update and result events like the real CLI.
const args = process.argv.slice(2);
const mode = process.env.FAKE_MODE || "ok";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flag = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : null;
};

let stdin = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) stdin += chunk;
const prompt = JSON.parse(stdin.split("\n")[0]).message.content;

// FAKE_MODE=fork mimics the CLI handing back a NEW conversation id on resume.
const resumed = flag("--conversation");
const conversationId = resumed
  ? mode === "fork" ? "ffffffff-" + Date.now().toString(16).padStart(4, "0") + "-0000-0000-000000000000" : resumed
  : "11111111-2222-3333-4444-555555555555";
// Real agy nests each payload under a key named after the event.
const out = (event, data = {}) => process.stdout.write(JSON.stringify({ event, [event]: data, ...(event === "init" ? { conversation_id: data.conversation_id } : {}) }) + "\n");
const text = JSON.stringify({
  promptChars: prompt.length,
  promptInArgs: args.some((a) => a.includes(prompt)),
  resumed,
  model: flag("--model"),
  effort: flag("--effort"),
  hasSchema: flag("--json-schema") !== null,
});

out("init", { conversation_id: conversationId, tools: [] });
if (mode === "hang") await sleep(60_000);
if (mode === "slow") await sleep(400);
out("step_update", { step_type: "agent_response", text_delta: text.slice(0, 20) });
if (mode === "slow") await sleep(400);
if (mode === "error") {
  out("result", { conversation_id: conversationId, status: "ERROR", error: "boom", finished_reason: "error" });
  process.exit(1);
}
out("step_update", { step_type: "agent_response", text_delta: text.slice(20) });
out("result", {
  conversation_id: conversationId,
  status: "SUCCESS",
  response: text,
  usage: { input_tokens: 30, output_tokens: 12, total_tokens: 42 },
});
