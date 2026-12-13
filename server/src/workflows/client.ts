import { Client } from "@upstash/workflow";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";

let client: Client | null = null;

/**
 * Workflows need QStash. In local development `QSTASH_DEV=true` starts the
 * QStash dev server, so no token is needed. PUBLIC_API_URL is the address
 * QStash calls back to.
 */
export const isWorkflowConfigured = (): boolean =>
  Boolean(
    (env.QSTASH_TOKEN || env.QSTASH_DEV === "true") && env.PUBLIC_API_URL,
  );

const getClient = (): Client => {
  if (!client) client = new Client({ token: env.QSTASH_TOKEN ?? "" });
  return client;
};

/** Trigger a workflow run. Returns the run id, or null when not configured. */
export const triggerWorkflow = async ({
  workflowRunId,
  path,
  body,
}: {
  workflowRunId: string;
  path: string;
  body: Record<string, unknown>;
}): Promise<string | null> => {
  if (!isWorkflowConfigured()) {
    logger.debug(
      { path, workflowRunId },
      "Workflow trigger skipped: QStash is not configured",
    );
    return null;
  }

  try {
    const { workflowRunId: runId } = await getClient().trigger({
      url: `${env.PUBLIC_API_URL!.replace(/\/$/, "")}/workflows/${path}`,
      workflowRunId,
      body,
    });
    return runId;
  } catch (error) {
    logger.warn(
      { err: error, path, workflowRunId },
      "Workflow trigger failed",
    );
    return null;
  }
};

export const cancelWorkflow = async (
  workflowRunId?: string | null,
): Promise<void> => {
  if (!workflowRunId || !isWorkflowConfigured()) return;

  try {
    await getClient().cancel(workflowRunId);
  } catch (error) {
    logger.warn({ err: error, workflowRunId }, "Workflow cancel failed");
  }
};
