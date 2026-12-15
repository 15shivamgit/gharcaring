import "server-only";
import { mkdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/*
 * Disk storage for uploads (03-data-model §6, ADR-030). `UPLOADS_DIR` sits outside `public/`
 * and outside the deployed app folder, so files are never served statically and survive a
 * redeploy. Paths stored in the DB are relative and always built by the server.
 *
 * `turbopackIgnore` comments: these paths are only known at runtime, so without them Next's
 * output tracing would copy the whole project into the server build.
 */

export function uploadsRoot(): string {
  const configured = process.env.UPLOADS_DIR;
  if (!configured && process.env.NODE_ENV === "production") {
    throw new Error("UPLOADS_DIR is not set");
  }
  return path.resolve(/* turbopackIgnore: true */ configured || "../.uploads");
}

/** Absolute path for a stored relative path; refuses anything that escapes the root. */
export function absolutePath(relative: string): string {
  const root = uploadsRoot();
  const full = path.resolve(/* turbopackIgnore: true */ root, relative);
  if (!full.startsWith(root + path.sep)) throw new Error("Path escapes UPLOADS_DIR");
  return full;
}

/** Writes via a temp file + rename so a reader never sees a half-written file. */
export async function saveFile(relative: string, bytes: Uint8Array): Promise<void> {
  const full = absolutePath(relative);
  await mkdir(/* turbopackIgnore: true */ path.dirname(full), { recursive: true });
  const temp = `${full}.${process.pid}.tmp`;
  await writeFile(/* turbopackIgnore: true */ temp, bytes);
  await rename(/* turbopackIgnore: true */ temp, full);
}

export async function readStoredFile(relative: string): Promise<Buffer | null> {
  try {
    return await readFile(/* turbopackIgnore: true */ absolutePath(relative));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Deletes a stored file; a missing file is fine (already gone). */
export async function removeStoredFile(relative: string): Promise<void> {
  try {
    await unlink(/* turbopackIgnore: true */ absolutePath(relative));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

/** Deletes a stored folder and everything in it (e.g. a booking's cached invoice PDFs); missing is fine. */
export async function removeStoredDir(relative: string): Promise<void> {
  await rm(/* turbopackIgnore: true */ absolutePath(relative), { recursive: true, force: true });
}
