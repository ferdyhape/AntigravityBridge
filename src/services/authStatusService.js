import { runAgyCli } from "./agyProcess.js";
import { updateSessionAuth } from "../db/sessionRepository.js";

// Antigravity signs in once per host (Google OAuth, kept in the OS keyring),
// so every account of this gateway shares that one login. Accounts stay
// separate everywhere else: history, workspace and API keys.

const STATUS_TTL_MS = 30_000;
let cached = null; // { at, data }

/** Whether `agy` is signed in on this host. Cached briefly. */
export async function getHostLogin({ force = false } = {}) {
  if (!force && cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.data;
  const { stdout, stderr, code } = await runAgyCli(["login", "--status"]);
  const message = (stdout || stderr).trim().split("\n")[0] || "";
  const data = { loggedIn: code === 0, message };
  cached = { at: Date.now(), data };
  return data;
}

/** Parses `agy models`: one "<id>\t<display name>" per line. */
export function parseModels(stdout) {
  return stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split("\t"))
    .filter((p) => p.length >= 2 && /^[A-Za-z0-9._-]+$/.test(p[0]))
    .map(([id, displayName]) => ({ id, displayName: displayName.trim() }));
}

/** Parses `agy usage`: "<group>\t<label>\t<percent>\t<reset>" rows. */
export function parseUsage(stdout) {
  return stdout
    .split("\n")
    .map((l) => l.trim().split("\t"))
    .filter((p) => p.length >= 4)
    .map(([group, label, remaining, resetsAt]) => ({ group, label, remaining, resetsAt }));
}

export async function getAuthStatus(uid) {
  const host = await getHostLogin();
  if (!host.loggedIn) {
    await updateSessionAuth(uid, { loggedIn: false, email: null, orgName: null }).catch(() => {});
    return { ok: true, data: { loggedIn: false, message: host.message } };
  }
  const label = "Google OAuth (shared host login)";
  await updateSessionAuth(uid, { loggedIn: true, email: label, orgName: null }).catch(() => {});
  return { ok: true, data: { loggedIn: true, authMethod: "google-oauth", login: label, email: label, orgName: null } };
}
