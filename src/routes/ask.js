import { Router } from "express";
import { runAgy } from "../services/agyProcess.js";
import { reduceOutput, buildResult } from "../services/agyEvents.js";
import { buildAgyArgs, RequestError } from "../services/askArgs.js";
import { touchSession } from "../db/sessionRepository.js";

export const askRouter = Router();

// One-shot call: waits for the whole answer. For slow calls use POST /jobs
// (same body plus a required runId), which returns at once with a job id.
askRouter.post("/ask", async (req, res) => {
  let built;
  try {
    built = buildAgyArgs(req.body);
  } catch (e) {
    if (e instanceof RequestError) return res.status(e.status).json({ error: e.message });
    throw e;
  }

  const { stdout, stderr, code } = await runAgy(built.args, req.configDir, built.stdin, { mcpServers: built.mcpServers });
  await touchSession(req.uid).catch(() => {});

  const run = reduceOutput(stdout);
  if (code !== 0 || run.error || !run.text) {
    return res.status(500).json({
      error: run.error || stderr.trim() || `agy exited with code ${code} without an answer`,
    });
  }
  res.json(buildResult(run, { schema: built.schema }));
});