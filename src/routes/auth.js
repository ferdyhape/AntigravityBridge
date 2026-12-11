import { Router } from "express";

import { getAuthStatus, getHostLogin, parseUsage } from "../services/authStatusService.js";
import { runAgyCli, startHostLogin } from "../services/agyProcess.js";
import * as apiKeyService from "../services/apiKeyService.js";
import { listModels, clearModelsCache } from "../services/modelsService.js";

// Everything under /auth: status, models, quota and API keys.
export const authRouter = Router();

// Antigravity signs in once per host, so every account shares that login.
// `agy login` is run by the operator on the server; "recheck" just refreshes
// the cached status once they have done it.
authRouter.get("/status", async (req, res) => {
  if (req.query.recheck) {
    await getHostLogin({ force: true });
    clearModelsCache();
  }
  const result = await getAuthStatus(req.uid);
  if (!result.ok) return res.status(500).json(result);
  res.json(result.data);
});

// Opens the Google sign-in in a browser on the host machine; the UI polls /status.
authRouter.post("/login", (req, res) => {
  startHostLogin();
  res.json({ ok: true });
});

// Signs the HOST out of Antigravity, which affects every account.
authRouter.post("/logout", async (req, res) => {
  const { stdout, stderr, code } = await runAgyCli(["logout"]);
  await getHostLogin({ force: true });
  clearModelsCache();
  if (code !== 0) return res.status(502).json({ error: (stderr || stdout).trim() || "Logout failed" });
  res.json({ ok: true });
});

// Model list from `agy models`.
authRouter.get("/models", async (req, res) => {
  try {
    res.json({ models: await listModels() });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// Quota of the shared login, from `agy usage`.
authRouter.get("/usage", async (req, res) => {
  const { stdout, code, stderr } = await runAgyCli(["usage"]);
  if (code !== 0) return res.status(502).json({ error: (stderr || stdout).trim() || "Could not read usage" });
  res.json({ rows: parseUsage(stdout) });
});
// API keys let this same identity (whichever session req.uid resolved
// to — cookie or an existing key) be driven from outside a browser, e.g.
// `curl -H "Authorization: Bearer gmk_..." .../ask`. Management is
// self-service only: there's no admin visibility into key values or
// listings, by design (see the earlier scoping discussion).

authRouter.get("/api-keys", async (req, res) => {
  res.json({ rows: await apiKeyService.listApiKeys(req.uid) });
});

authRouter.post("/api-keys", async (req, res) => {
  const { name } = req.body || {};
  const created = await apiKeyService.createApiKey(req.uid, typeof name === "string" ? name.trim() : "");
  res.json(created);
});

authRouter.delete("/api-keys/:id", async (req, res) => {
  const removed = await apiKeyService.revokeApiKey(req.uid, req.params.id);
  if (!removed) return res.status(404).json({ error: "Key not found" });
  res.json({ ok: true });
});
