import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const PUBLIC_DIR = path.join(ROOT_DIR, "public");
export const SESSIONS_ROOT = path.join(ROOT_DIR, ".agy-sessions");
// Neutral home used for host-wide commands (login status, model list).
export const HOST_DIR = path.join(SESSIONS_ROOT, "_host");

// AGY_BIN wins; otherwise the copy installed in this project's vendor/agy
// (see README), otherwise whatever is on PATH.
function resolveAgyBin() {
  if (process.env.AGY_BIN) return process.env.AGY_BIN;
  const exe = process.platform === "win32" ? "agy.exe" : "agy";
  const local = path.join(ROOT_DIR, "vendor", "agy", exe);
  if (fs.existsSync(local)) return local;
  return exe;
}
export const AGY_BIN = resolveAgyBin();

// Only what Windows/Node needs to run a child process is passed through.
// Home-related variables are set per account in agyEnv, and the parent's
// GEMINI_API_KEY is never forwarded: it would switch agy to API-key mode.
const PASSTHROUGH_VARS = [
  "PATH",
  "SystemRoot",
  "windir",
  "TEMP",
  "TMP",
  "ComSpec",
  "PATHEXT",
  "HOMEDRIVE",
  "LANG",
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
];

// One isolated folder per account: its own HOME (conversation history,
// settings, logs) and an empty working directory for each call.
// Ids are per-account UUIDs (see middleware/sessionCookie.js).
export function sessionConfigDir(id) {
  return path.join(SESSIONS_ROOT, id);
}

export function homeDir(configDir) {
  return path.join(configDir, "home");
}

export function ensureHome(configDir) {
  const home = homeDir(configDir);
  fs.mkdirSync(path.join(home, "AppData", "Roaming"), { recursive: true });
  fs.mkdirSync(path.join(home, "AppData", "Local"), { recursive: true });
  fs.mkdirSync(path.join(configDir, "calls"), { recursive: true });
}

// Every built-in capability that can touch the host is denied. Deny rules beat
// allow rules, so MCP is denied wholesale unless the call names servers, in
// which case exactly those servers are allowed.
function permissionSettings(serverNames) {
  const deny = ["command(*)", "write_file(*)", "read_file(*)", "read_url(*)", "execute_url(*)", "download_url(*)"];
  const settings = { permissions: { deny } };
  if (serverNames.length) settings.permissions.allow = serverNames.map((n) => `mcp(${n}/*)`);
  else deny.push("mcp(*)");
  return settings;
}

// Per-call scratch: an empty working directory (so no repo files, rules or
// skills can be picked up), the lockdown settings, and, when the call uses
// MCP, a workspace-level MCP config naming only the allowed servers.
export function prepareCall(configDir, { mcpServers } = {}) {
  ensureHome(configDir);
  const id = crypto.randomUUID();
  const workDir = path.join(configDir, "calls", id);
  const settingsFile = path.join(configDir, "calls", `${id}.settings.json`);
  fs.mkdirSync(workDir, { recursive: true });

  const names = mcpServers ? Object.keys(mcpServers) : [];
  fs.writeFileSync(settingsFile, JSON.stringify(permissionSettings(names)));
  if (names.length) {
    const agents = path.join(workDir, ".agents");
    fs.mkdirSync(agents, { recursive: true });
    const servers = {};
    for (const [name, def] of Object.entries(mcpServers)) servers[name] = { command: def.command, args: def.args };
    fs.writeFileSync(path.join(agents, "mcp_config.json"), JSON.stringify({ mcpServers: servers }));
  }
  return { workDir, settingsFile };
}

export function cleanupCall(call) {
  if (!call) return;
  fs.rmSync(call.workDir, { recursive: true, force: true });
  fs.rmSync(call.settingsFile, { force: true });
}

export function agyEnv(configDir) {
  const env = {};
  for (const key of PASSTHROUGH_VARS) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  const home = homeDir(configDir);
  return {
    ...env,
    USERPROFILE: home,
    HOME: home,
    APPDATA: path.join(home, "AppData", "Roaming"),
    LOCALAPPDATA: path.join(home, "AppData", "Local"),
    NO_COLOR: "1",
  };
}

export const DEFAULT_SYSTEM_PROMPT =
  "You are called here as a general-purpose assistant for automated workflows and task automation. " +
  "Callers may send a data payload (JSON, logs, plain text, etc.) embedded in the prompt and ask you to " +
  "analyze, extract, summarize, or transform it, or ask for help with any other task. Respond directly " +
  "and concisely, focused on what was actually asked, without extra pleasantries. You have no tools or " +
  "file access in this session: work only from what is given in the prompt.";

export const DEFAULT_SYSTEM_PROMPT_WITH_TOOLS =
  "You are called here as a general-purpose assistant for automated workflows and task automation. " +
  "Callers may send a data payload (JSON, logs, plain text, etc.) embedded in the prompt and ask you to " +
  "analyze, extract, summarize, or transform it, or ask for help with any other task. Respond directly " +
  "and concisely, focused on what was actually asked, without extra pleasantries. Tools have been " +
  "provided to you for this session: use them to verify anything you are asked about rather than " +
  "guessing, and never report a result you did not actually get back from a tool.";
