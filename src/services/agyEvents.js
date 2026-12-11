// Turns agy's `--output-format stream-json` JSONL stream into one run state.
// The same reducer serves /ask (feed every line, read the result at the end)
// and /jobs (feed lines as they arrive, read stage/progress any time).
//
// Event shapes used (everything else is ignored):
//   {event:"init", conversation_id, init:{model?}}
//   {event:"step_update", step_update:{step_type, state, text_delta?, tool_info?}}
//   {event:"result", result:{status, response, error?, structured_output?, usage}}

export function newRun() {
  return {
    stage: "starting",
    sessionId: null,
    model: null,
    text: "",
    outputChars: 0,
    events: 0,
    preview: "",
    final: null,
    error: null,
  };
}

const PREVIEW_CHARS = 600;

export function applyLine(run, line) {
  let ev;
  try {
    ev = JSON.parse(line);
  } catch {
    return false;
  }
  if (!ev || typeof ev.event !== "string") return false;
  run.events += 1;

  switch (ev.event) {
    case "init":
      if (ev.conversation_id) run.sessionId = ev.conversation_id;
      if (ev.init?.model) run.model = ev.init.model;
      break;
    case "step_update": {
      const s = ev.step_update || {};
      if (s.conversation_id && !run.sessionId) run.sessionId = s.conversation_id;
      if (s.step_type === "agent_response") {
        run.stage = "writing";
        if (typeof s.text_delta === "string") {
          run.text += s.text_delta;
          run.outputChars += s.text_delta.length;
          run.preview = (run.preview + s.text_delta).slice(-PREVIEW_CHARS);
        }
      } else if (s.step_type === "tool") {
        run.stage = s.state === "DONE" ? "thinking" : "tool";
      }
      break;
    }
    case "result": {
      const r = ev.result || {};
      run.final = r;
      if (r.conversation_id) run.sessionId = r.conversation_id;
      // The final response is authoritative; text_delta chunks are a fallback.
      if (typeof r.response === "string" && r.response) run.text = r.response;
      if (r.status && r.status !== "SUCCESS" && !run.error) {
        run.error = (typeof r.error === "string" ? r.error : r.error?.message) || `Antigravity finished with status '${r.status}'`;
      }
      break;
    }
    default:
      break;
  }
  return true;
}

/** Feeds a whole stdout capture (used by /ask). */
export function reduceOutput(stdout) {
  const run = newRun();
  for (const line of stdout.split("\n")) {
    const t = line.trim();
    if (t.startsWith("{")) applyLine(run, t);
  }
  return run;
}

/**
 * The object /ask and finished jobs return. Field names follow the shape the
 * Claude, Copilot and Gemini bridges return, so existing callers keep
 * working: `result` is the answer text, `session_id` resumes the conversation.
 */
export function buildResult(run, { schema } = {}) {
  const out = {
    type: "result",
    subtype: "success",
    is_error: false,
    result: run.text,
    session_id: run.sessionId,
    model: run.model,
    usage: run.final?.usage ?? null,
  };

  if (schema) {
    // agy validates against the schema itself and returns structured_output.
    const structured = run.final?.structured_output;
    if (structured !== undefined && structured !== null) {
      out.structured_output = structured;
    } else {
      const parsed = extractJson(run.text);
      if (parsed.ok) {
        out.structured_output = parsed.value;
      } else {
        out.is_error = true;
        out.subtype = "error_invalid_json";
        out.error = parsed.error;
      }
    }
  }
  return out;
}

/** Pulls a JSON object out of an answer that may be wrapped in a code fence or prose. */
export function extractJson(text) {
  const candidates = [];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1]);
  candidates.push(text);
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));

  for (const c of candidates) {
    try {
      const value = JSON.parse(c.trim());
      if (value && typeof value === "object") return { ok: true, value };
    } catch {
      /* try the next candidate */
    }
  }
  return { ok: false, error: "The model did not return valid JSON" };
}
