import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

/** MySQL/MariaDB errors where retrying the whole transaction is the documented fix. */
const RETRYABLE = new Set([
  1213, // ER_LOCK_DEADLOCK — InnoDB rolled this transaction back
  1205, // ER_LOCK_WAIT_TIMEOUT
  1020, // ER_CHECKREAD — MariaDB 11.6+ (Hostinger): a row we lock changed after our transaction's first read
]);

function errno(error: unknown): number | undefined {
  let e: unknown = error;
  // Drizzle wraps driver errors; the mysql2 error sits in `cause`.
  for (let i = 0; i < 3 && e && typeof e === "object"; i++) {
    const n = (e as { errno?: unknown }).errno;
    if (typeof n === "number") return n;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

export function isRetryableDbError(error: unknown): boolean {
  const n = errno(error);
  return n !== undefined && RETRYABLE.has(n);
}

type CommitHook = () => Promise<void>;

/** The hooks of the `withTxRetry` call we are inside (per try: a retried try starts empty). */
const commitHooks = new AsyncLocalStorage<CommitHook[]>();

/**
 * Runs `hook` once the transaction we are inside has committed: after the outermost `withTxRetry`
 * returns, never for a try that was rolled back. Used for side effects outside the database (the
 * push after a notification row, P6-T03). Outside any `withTxRetry` it does nothing and returns
 * false; the caller's data must not depend on the hook running (the push cron catches up).
 */
export function afterCommit(hook: CommitHook): boolean {
  const hooks = commitHooks.getStore();
  hooks?.push(hook);
  return hooks !== undefined;
}

async function runHooks(hooks: CommitHook[]): Promise<void> {
  for (const hook of hooks) {
    try {
      await hook();
    } catch (error) {
      console.error("[db] after-commit hook failed", error instanceof Error ? error.message : error);
    }
  }
}

/**
 * Runs `work` (one whole transaction) again when the database aborted it for a deadlock or lock
 * timeout. Only wrap work that is safe to repeat from the start (no side effects outside the DB:
 * register those with `afterCommit`). When `work` succeeds, the hooks it registered run (a nested
 * call hands them to the outer one, which runs them after its own commit); a hook that fails is
 * logged and never fails the caller.
 */
export async function withTxRetry<T>(work: () => Promise<T>, attempts = 3): Promise<T> {
  const outer = commitHooks.getStore();
  for (let attempt = 1; ; attempt++) {
    const hooks: CommitHook[] = [];
    try {
      const result = await commitHooks.run(hooks, work);
      if (outer) outer.push(...hooks);
      else await runHooks(hooks);
      return result;
    } catch (error) {
      if (attempt >= attempts || !isRetryableDbError(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20 * attempt + Math.random() * 30));
    }
  }
}
