import { afterAll, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { rateLimit } from "@/lib/db/schema";
import { uuidv7 } from "@/lib/db/ids";

// P0-T13: MariaDB (Hostinger) and MySQL must treat a locking read the same way (lib/db/client.ts).

const db = requireDb();
const id = uuidv7();

afterAll(async () => {
  await db.delete(rateLimit).where(eq(rateLimit.id, id));
  await closeDb();
});

it("a row changed by someone else after our first read can still be locked, and shows its newest value", async () => {
  await db.insert(rateLimit).values({ id, key: `test:${id}`, count: 1, lastRequest: 0 });
  const row = () => eq(rateLimit.id, id);
  await db.transaction(async (tx) => {
    await tx.select().from(rateLimit).where(row()); // the transaction's view of the data starts here
    await db.update(rateLimit).set({ count: 5 }).where(row()); // another connection
    const [locked] = await tx.select({ count: rateLimit.count }).from(rateLimit).where(row()).for("update");
    expect(locked!.count).toBe(5);
    await tx.update(rateLimit).set({ count: locked!.count + 1 }).where(row());
  });
  const [after] = await db.select({ count: rateLimit.count }).from(rateLimit).where(row());
  expect(after!.count).toBe(6);
});
