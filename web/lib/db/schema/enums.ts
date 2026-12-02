// Enum value lists (03-data-model §1). Append new values at the end only — never reorder or rename.

export const userRoles = ["customer", "mechanic", "admin"] as const;
export type UserRole = (typeof userRoles)[number];

export const appLocales = ["en", "hi"] as const;
export type AppLocale = (typeof appLocales)[number];
