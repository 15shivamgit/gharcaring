import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { cronRuns } from "@/lib/db/schema";
import type { CronJob } from "./jobs";

/*
 * Runs a cron job's work and records the run in `cron_runs` (AC-T16, 09 §6.8): started (`running`),
 * then `ok` or `error` with the duration. Recording is best effort: a failed write is logged and
 * never stops or fails the job itself. The job's own error is recorded as a short code and rethrown.
 */

export function errorCode(error: unknown): string {
  const code = error instanceof Error ? ((error as Error & { code?: unknown }).code ?? error.name) : "Error";
  return String(code).replace(/[^\w.-]/g, "_").slice(0, 100) || "Error";
}

async function record(job: CronJob, values: Partial<typeof cronRuns.$inferInsert> & { lastStartedAt?: Date }) {
  try {
    const db = getDb();
    if (!db) return;
    if (values.lastStartedAt) {
      const row = { job, lastStartedAt: values.lastStartedAt, lastFinishedAt: null, lastStatus: "running" as const, lastDurationMs: null, lastError: null };
      await db.insert(cronRuns).values(row).onDuplicateKeyUpdate({ set: { lastStartedAt: row.lastStartedAt, lastStatus: "running" } });
    } else {
      await db.update(cronRuns).set(values).where(eq(cronRuns.job, job));
    }
  } catch (error) {
    console.warn(`[cron] ${job}: couldn't record the run (${errorCode(error)})`);
  }
}

export async function runCronJob<T>(job: CronJob, work: () => Promise<T>, clock: () => number = Date.now): Promise<T> {
  const started = clock();
  await record(job, { lastStartedAt: new Date(started) });
  try {
    const result = await work();
    const finished = clock();
    await record(job, { lastFinishedAt: new Date(finished), lastStatus: "ok", lastDurationMs: finished - started, lastError: null });
    return result;
  } catch (error) {
    const finished = clock();
    await record(job, { lastFinishedAt: new Date(finished), lastStatus: "error", lastDurationMs: finished - started, lastError: errorCode(error) });
    throw error;
  }
}
