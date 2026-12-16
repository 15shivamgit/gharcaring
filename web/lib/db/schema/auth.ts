import { bigint, boolean, datetime, index, int, mysqlTable, text, varchar } from "drizzle-orm/mysql-core";
import { asciiVarchar, createdAt, updatedAt, uuidColumn } from "./columns";

/*
 * Better Auth tables (ADR-030 §5, 03-data-model §3). Field set taken from Better Auth 1.7
 * `getAuthTables()` with the phone-number and two-factor plugins and database rate limiting.
 * Property keys must stay Better Auth's field names; SQL column names are snake_case.
 * Don't add business columns here — they belong in `profiles`. The one GharCare addition is
 * `session.mfa_verified_at` (staff two-step sign-in, P8-T04), declared to Better Auth as a session field.
 */

const dt = (name: string) => datetime(name, { mode: "date", fsp: 3 });

export const user = mysqlTable("user", {
  id: uuidColumn("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  // Phone sign-up fills this with a placeholder (`…@phone.gharcare.invalid`).
  email: varchar("email", { length: 255 }).notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  // E.164, e.g. +919876543210
  phoneNumber: asciiVarchar("phone_number", { length: 16 }).unique(),
  phoneNumberVerified: boolean("phone_number_verified"),
  // Two-factor plugin (P8-T04): true once a staff member confirmed their authenticator app.
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
});

export const session = mysqlTable(
  "session",
  {
    id: uuidColumn("id").primaryKey(),
    expiresAt: dt("expires_at").notNull(),
    token: asciiVarchar("token", { length: 255 }).notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: varchar("ip_address", { length: 64 }),
    userAgent: text("user_agent"),
    userId: uuidColumn("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Set only when the two-factor plugin created the session (code or backup code), guides/05 §4.1.
    mfaVerifiedAt: dt("mfa_verified_at"),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = mysqlTable(
  "account",
  {
    id: uuidColumn("id").primaryKey(),
    accountId: varchar("account_id", { length: 255 }).notNull(),
    providerId: varchar("provider_id", { length: 64 }).notNull(),
    userId: uuidColumn("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: dt("access_token_expires_at"),
    refreshTokenExpiresAt: dt("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

/** Pending OTPs (`phone-number-otp-<phone>` → `code:attempts`). */
export const verification = mysqlTable(
  "verification",
  {
    id: uuidColumn("id").primaryKey(),
    identifier: asciiVarchar("identifier", { length: 255 }).notNull(),
    value: text("value").notNull(),
    expiresAt: dt("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

/** Better Auth rate limiter, `storage: "database"`. */
export const rateLimit = mysqlTable("rate_limit", {
  id: uuidColumn("id").primaryKey(),
  key: asciiVarchar("key", { length: 255 }).notNull().unique(),
  count: int("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

/** Two-factor plugin (P8-T04): one authenticator per staff member; secret and backup codes encrypted. */
export const twoFactor = mysqlTable("two_factor", {
  id: uuidColumn("id").primaryKey(),
  secret: text("secret").notNull(),
  backupCodes: text("backup_codes").notNull(),
  userId: uuidColumn("user_id")
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: "cascade" }),
  verified: boolean("verified").notNull().default(true),
  failedVerificationCount: int("failed_verification_count").notNull().default(0),
  lockedUntil: dt("locked_until"),
});
