import spawn from "cross-spawn";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { AGY_BIN, HOST_DIR, agyEnv, ensureHome, prepareCall, cleanupCall } from "../config/agy.js";

// The only module that knows how to invoke the `agy` binary. Everything else
// depends on this small contract: args + a config dir in, a child process or
// its collected output out.
//
// Every inference call gets its own scratch directory and lockdown settings
// (see prepareCall); both are deleted again when the child exits.

export function spawnAgy(args, configDir, { mcpServers } = {}) {
  const call = prepareCall(configDir, { mcpServers });
  let child;
  try {
    child = spawn(AGY_BIN, [...args, "--settings", call.settingsFile], { cwd: call.workDir, env: agyEnv(configDir) });
  } catch (e) {
    cleanupCall(call);
    throw e;
  }
  const cleanup = () => cleanupCall(call);
  child.on("close", cleanup);
  child.on("error", cleanup);
  return child;
}

export function runAgy(args, configDir, stdin, options) {
  return new Promise((resolve, reject) => {
    const child = spawnAgy(args, configDir, options);
    if (stdin !== undefined) {
      child.stdin.on("error", () => {});
      child.stdin.end(stdin);
    }

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout, stderr, code }));
  });
}

// Host-wide helper commands (`login --status`, `models`): no lockdown needed.
export function runAgyCli(args, { timeoutMs = 20_000 } = {}) {
  return new Promise((resolve) => {
    fs.mkdirSync(HOST_DIR, { recursive: true });
    ensureHome(HOST_DIR);
    let child;
    try {
      child = spawn(AGY_BIN, args, { cwd: HOST_DIR, env: agyEnv(HOST_DIR) });
    } catch (e) {
      return resolve({ stdout: "", stderr: e.message, code: -1 });
    }
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => killProcessTree(child), timeoutMs);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ stdout, stderr: stderr || e.message, code: -1 });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, code });
    });
  });
}

// `agy login` opens the Google sign-in in a browser on THIS machine, so it only
// makes sense when the operator is at the host. Runs with the real environment
// (not the per-account HOME) so the login lands where every account sees it.
let loginChild = null;
export function startHostLogin({ timeoutMs = 5 * 60_000 } = {}) {
  if (loginChild && loginChild.exitCode === null) return false;
  loginChild = spawn(AGY_BIN, ["login"], { stdio: "ignore", windowsHide: false });
  loginChild.on("error", () => {});
  const timer = setTimeout(() => killProcessTree(loginChild), timeoutMs);
  loginChild.on("close", () => clearTimeout(timer));
  return true;
}

export function killProcessTree(child) {
  if (!child || child.killed) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  } else {
    child.kill("SIGTERM");
  }
}
