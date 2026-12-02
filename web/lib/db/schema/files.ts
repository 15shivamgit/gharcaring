import { index, int, mysqlEnum, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { asciiVarchar, createdAt, uuidColumn } from "./columns";
import { fileKinds } from "./enums";
import { profiles } from "./profiles";

/**
 * Uploaded files (03-data-model §6). Bytes live on disk under `UPLOADS_DIR` at `path`;
 * they are served only by `GET /api/files/{id}`, which applies the read rule for `kind`.
 */
export const files = mysqlTable(
  "files",
  {
    id: uuidColumn("id").primaryKey(),
    ownerId: uuidColumn("owner_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    kind: mysqlEnum("kind", fileKinds).notNull(),
    // Relative to UPLOADS_DIR, always built by the server (lib/files/paths.ts).
    path: asciiVarchar("path", { length: 255 }).notNull(),
    // Allow-listed and detected from the bytes, never the client's header.
    mime: varchar("mime", { length: 100 }).notNull(),
    sizeBytes: int("size_bytes", { unsigned: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("files_owner_kind_idx").on(t.ownerId, t.kind)],
);

export type StoredFile = typeof files.$inferSelect;
