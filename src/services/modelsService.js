import { runAgyCli } from "./agyProcess.js";
import { parseModels } from "./authStatusService.js";

const CACHE_TTL_MS = 10 * 60 * 1000;
let cache = null; // { data, expiresAt }

// Model list from `agy models`, shared by every account because it is the
// host's login that decides which models exist.
export async function listModels() {
  if (cache && cache.expiresAt > Date.now()) return cache.data;

  const { stdout, stderr, code } = await runAgyCli(["models"]);
  const models = parseModels(stdout);
  if (code !== 0 || !models.length) {
    throw new Error((stderr || stdout).trim().split("\n").pop() || "Could not list models");
  }

  cache = { data: models, expiresAt: Date.now() + CACHE_TTL_MS };
  return models;
}

export function clearModelsCache() {
  cache = null;
}
