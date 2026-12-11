import { DEFAULT_SYSTEM_PROMPT, DEFAULT_SYSTEM_PROMPT_WITH_TOOLS } from "../config/agy.js";
import { env } from "../config/env.js";

// Builds the `agy` command line (and stdin) for /ask and /jobs from one
// request body, so both endpoints validate and lock down a call identically.
//
// The prompt goes to the child's stdin as one stream-json "user" event, not
// the command line (which is capped on Windows). agy has no system-prompt
// flag, so the system prompt is sent at the top of that message. Tool
// lockdown is not a flag: see prepareCall in config/agy.js.

export const EFFORTS = ["none", "low", "medium", "high", "xhigh", "max"];
const RUN_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const SESSION_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;
const MODEL_PATTERN = /^[A-Za-z0-9._:\-[\]() ]{1,100}$/;
const MAX_SYSTEM_PROMPT_CHARS = 100_000;

export class RequestError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/**
 * @param {object} body the request body
 * @param {{requireRunId?: boolean, sessionIdOverride?: string}} [options]
 * @returns {{args: string[], stdin: string, runId: string|null, sessionId: string|null, schema: object|null, mcpServers: object|null}}
 */
export function buildAgyArgs(body, { requireRunId = false, sessionIdOverride } = {}) {
  const { prompt, model, systemPrompt, mcpServers, runId, effort, jsonSchema } = body || {};
  const sessionId = sessionIdOverride ?? body?.sessionId ?? null;

  if (!prompt || typeof prompt !== "string") {
    throw new RequestError("Field 'prompt' (string) is required");
  }
  if (requireRunId && (runId === undefined || runId === null || runId === "")) {
    throw new RequestError("Field 'runId' is required");
  }
  if (runId !== undefined && runId !== null && !RUN_ID_PATTERN.test(String(runId))) {
    throw new RequestError("Field 'runId' must be 1-64 characters of letters, digits, '_' or '-'");
  }
  if (sessionId !== null && !SESSION_ID_PATTERN.test(String(sessionId))) {
    throw new RequestError("Field 'sessionId' is not a valid session id");
  }
  if (model !== undefined && (typeof model !== "string" || (model && !MODEL_PATTERN.test(model)))) {
    throw new RequestError("Field 'model' is not a valid model name");
  }
  if (systemPrompt !== undefined && typeof systemPrompt !== "string") {
    throw new RequestError("Field 'systemPrompt' must be a string");
  }
  if (typeof systemPrompt === "string" && systemPrompt.length > MAX_SYSTEM_PROMPT_CHARS) {
    throw new RequestError(`Field 'systemPrompt' is longer than ${MAX_SYSTEM_PROMPT_CHARS} characters`);
  }
  if (effort !== undefined && !EFFORTS.includes(effort)) {
    throw new RequestError(`Field 'effort' must be one of: ${EFFORTS.join(", ")}`);
  }

  let schema = null;
  if (jsonSchema !== undefined && jsonSchema !== null) {
    try {
      schema = typeof jsonSchema === "string" ? JSON.parse(jsonSchema) : jsonSchema;
    } catch {
      throw new RequestError("Field 'jsonSchema' must be a JSON Schema object (or its JSON text)");
    }
    if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
      throw new RequestError("Field 'jsonSchema' must be a JSON Schema object");
    }
  }

  const mcp = resolveMcpServers(mcpServers, runId);

  const args = ["--input-format", "stream-json", "--output-format", "stream-json", "-p="];
  if (model) args.push("--model", model);
  if (effort) args.push("--effort", effort);
  if (schema) args.push("--json-schema", JSON.stringify(schema));
  if (sessionId) args.push("--conversation", String(sessionId));

  const system = systemPrompt || (mcp ? DEFAULT_SYSTEM_PROMPT_WITH_TOOLS : DEFAULT_SYSTEM_PROMPT);
  const content = `<instructions>\n${system}\n</instructions>\n\n${prompt}`;

  return {
    args,
    stdin: JSON.stringify({ event: "user", message: { content } }) + "\n",
    runId: runId ? String(runId) : null,
    sessionId: sessionId ? String(sessionId) : null,
    schema,
    mcpServers: mcp,
  };
}

/**
 * Turns a request's list of MCP server NAMES into the config to spawn.
 *
 * The security boundary of this feature: a request may only ever name a
 * server, and the command actually spawned is looked up from env.mcpServers,
 * which only the operator can set. A request able to supply its own
 * {command, args} would be arbitrary code execution on this host.
 *
 * @returns {null | Record<string, {command: string, args: string[]}>}
 */
function resolveMcpServers(requested, runId) {
  if (requested === undefined || requested === null) return null;

  if (!Array.isArray(requested) || requested.some((n) => typeof n !== "string")) {
    throw new RequestError("Field 'mcpServers' must be an array of server names (strings)");
  }
  if (requested.length === 0) return null;

  const servers = {};

  for (const name of requested) {
    const def = env.mcpServers[name];
    if (!def) {
      const available = Object.keys(env.mcpServers);
      throw new RequestError(
        `Unknown MCP server '${name}'. ` +
          (available.length
            ? `This deployment offers: ${available.join(", ")}.`
            : "This deployment has no MCP servers configured (see MCP_SERVERS_JSON).")
      );
    }

    const args = [...def.args];
    if (runId && def.runIdFlag) args.push(def.runIdFlag, String(runId));

    servers[name] = { command: def.command, args };
  }

  return servers;
}
