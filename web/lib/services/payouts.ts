import "server-only";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { mechanicLedger, mechanics } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { dueAt } from "@/lib/data/payouts";
import { payoutInput, payoutNote, parseUntil } from "@/lib/payouts/rules";
import { writeAudit } from "./audit";

/*
 * Mark a partner paid / received (P7-T06, 09 §6.5, 03 §mechanic_ledger). One transaction:
 * the partner's `mechanics` row is locked so two staff can't settle the same balance twice; what
 * is due at the cut-off is recomputed; the `payout` entry is −amount when GharCare paid the
 * partner, +amount when the partner paid GharCare; audit `payout.record`.
 */

export type RecordedPayout = { id: string; amountPaise: number; duePaise: number };

function isReferenceTaken(error: unknown): boolean {
  for (let e: unknown = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const { code, message } = e as { code?: unknown; message?: unknown };
    if (code === "ER_DUP_ENTRY" && typeof message === "string" && message.includes("mechanic_ledger_reference_uq")) return true;
  }
  return false;
}

export async function recordPayout(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<RecordedPayout> {
  if (!hasPermission(actor, "payout.manage")) throw new AppError("FORBIDDEN");
  const parsed = payoutInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  const { mechanicId, amountPaise, reference } = parsed.data;
  // A future cut-off would count jobs not done yet: refuse rather than quietly move it.
  if (parseUntil(parsed.data.until, now) !== parsed.data.until) throw new AppError("VALIDATION", "until");
  const until = parsed.data.until;
  const scope = cityScope(actor);

  try {
    return await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        const [partner] = await tx
          .select({ id: mechanics.id })
          .from(mechanics)
          .where(
            and(
              eq(mechanics.id, mechanicId),
              eq(mechanics.employmentType, "partner"),
              scope ? or(isNull(mechanics.baseCity), inArray(mechanics.baseCity, scope)) : undefined,
            ),
          )
          .for("update");
        if (!partner) throw new AppError("NOT_FOUND");

        const { duePaise } = await dueAt(tx, mechanicId, until);
        if (duePaise === 0) throw new AppError("NOT_ALLOWED", "nothing due");
        if (amountPaise > Math.abs(duePaise)) throw new AppError("PAYOUT_TOO_MUCH", `due ${duePaise}`);

        const id = uuidv7();
        const signed = duePaise > 0 ? -amountPaise : amountPaise;
        await tx.insert(mechanicLedger).values({
          id,
          mechanicId,
          entryType: "payout",
          amountPaise: signed,
          reference,
          note: payoutNote(until),
          createdBy: actor.userId,
          createdAt: now,
        });
        await writeAudit(tx, actor, {
          action: "payout.record",
          targetTable: "mechanics",
          targetId: mechanicId,
          payload: { entryId: id, amountPaise: signed, reference, until, duePaise },
        });
        return { id, amountPaise: signed, duePaise };
      }),
    );
  } catch (error) {
    if (isReferenceTaken(error)) throw new AppError("PAYOUT_REFERENCE_USED");
    throw error;
  }
}
