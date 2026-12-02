import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { files, profiles } from "@/lib/db/schema";
import { setAvatar } from "@/lib/services/files";
import { canRead, getFileForRead } from "@/lib/data/files";
import { absolutePath } from "@/lib/files/storage";
import { AVATAR_MAX_BYTES } from "@/lib/files/limits";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestUser, deleteTestUsers } from "./helpers";

// P1-T06: avatar upload + file read rules (03-data-model §6).

const db = requireDb();
const created: string[] = [];
let alice: Actor;
let bob: Actor;
let admin: Actor;

/** A minimal byte string that passes the WebP header check. */
function fakeWebp(size = 200): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
  bytes.set([..."WEBPVP8 "].map((c) => c.charCodeAt(0)), 8);
  return bytes;
}

async function expectCode(promise: Promise<unknown>, code: AppError["code"]) {
  await expect(promise).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.code === code);
}

beforeAll(async () => {
  for (const role of ["customer", "customer", "admin"] as const) {
    created.push((await createTestUser(role)).userId);
  }
  [alice, bob, admin] = [
    { userId: created[0]!, role: "customer" },
    { userId: created[1]!, role: "customer" },
    { userId: created[2]!, role: "admin" },
  ];
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("setAvatar", () => {
  it("stores the file on disk and points the profile at it", async () => {
    const file = await setAvatar(alice, fakeWebp());
    expect(file.kind).toBe("avatar");
    expect(file.mime).toBe("image/webp");
    expect(file.path).toBe(`avatars/${alice.userId}/${file.id}.webp`);
    expect(existsSync(absolutePath(file.path))).toBe(true);

    const [p] = await db.select().from(profiles).where(eq(profiles.id, alice.userId));
    expect(p?.avatarFileId).toBe(file.id);
  });

  it("replacing the photo deletes the old row and file", async () => {
    const [before] = await db.select().from(profiles).where(eq(profiles.id, alice.userId));
    const [old] = await db.select().from(files).where(eq(files.id, before!.avatarFileId!));

    const next = await setAvatar(alice, fakeWebp(300));
    expect(next.id).not.toBe(old!.id);
    expect(await db.select().from(files).where(eq(files.id, old!.id))).toHaveLength(0);
    expect(existsSync(absolutePath(old!.path))).toBe(false);
    expect(await db.select().from(files).where(eq(files.ownerId, alice.userId))).toHaveLength(1);
  });

  it("accepts JPEG (Safari can't encode WebP)", async () => {
    const jpeg = new Uint8Array(100);
    jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
    const file = await setAvatar(bob, jpeg);
    expect(file.mime).toBe("image/jpeg");
    expect(file.path.endsWith(".jpg")).toBe(true);
  });

  it("rejects files that aren't WebP/JPEG by their bytes, whatever the name says", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    await expectCode(setAvatar(alice, png), "FILE_TYPE_NOT_ALLOWED");
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>");
    await expectCode(setAvatar(alice, svg), "FILE_TYPE_NOT_ALLOWED");
  });

  it("rejects empty and oversized files without touching the profile", async () => {
    const [before] = await db.select().from(profiles).where(eq(profiles.id, alice.userId));
    await expectCode(setAvatar(alice, new Uint8Array()), "VALIDATION");
    await expectCode(setAvatar(alice, fakeWebp(AVATAR_MAX_BYTES + 1)), "FILE_TOO_LARGE");
    const [after] = await db.select().from(profiles).where(eq(profiles.id, alice.userId));
    expect(after?.avatarFileId).toBe(before?.avatarFileId);
  });

  it("only changes the caller's own profile", async () => {
    const [bobBefore] = await db.select().from(profiles).where(eq(profiles.id, bob.userId));
    await setAvatar(alice, fakeWebp());
    const [bobAfter] = await db.select().from(profiles).where(eq(profiles.id, bob.userId));
    expect(bobAfter?.avatarFileId).toBe(bobBefore?.avatarFileId);
  });
});

describe("file read rules", () => {
  it("avatars are readable by everyone, signed in or not", async () => {
    const [p] = await db.select().from(profiles).where(eq(profiles.id, alice.userId));
    const id = p!.avatarFileId!;
    expect((await getFileForRead(null, id)).id).toBe(id);
    expect((await getFileForRead(bob, id)).id).toBe(id);
  });

  it("private kinds: owner and staff only", async () => {
    const id = uuidv7();
    await db.insert(files).values({
      id,
      ownerId: alice.userId,
      kind: "mechanic_doc",
      path: `mechanic-docs/${alice.userId}/${id}.webp`,
      mime: "image/webp",
      sizeBytes: 10,
    });
    expect((await getFileForRead(alice, id)).id).toBe(id);
    expect((await getFileForRead(admin, id)).id).toBe(id);
    await expectCode(getFileForRead(bob, id), "FORBIDDEN");
    await expectCode(getFileForRead(null, id), "UNAUTHENTICATED");
    expect(canRead(null, { kind: "booking_photo", ownerId: alice.userId })).toBe(false);
  });

  it("unknown or malformed ids are not found", async () => {
    await expectCode(getFileForRead(alice, uuidv7()), "NOT_FOUND");
    await expectCode(getFileForRead(alice, "../../etc/passwd"), "NOT_FOUND");
  });
});
