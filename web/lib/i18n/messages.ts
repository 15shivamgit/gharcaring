import type { Locale } from "./config";
import type en from "@/messages/en.json";

export type Messages = typeof en;

const loaders: Record<Locale, () => Promise<Messages>> = {
  en: () => import("@/messages/en.json").then((m) => m.default),
  hi: () => import("@/messages/hi.json").then((m) => m.default as Messages),
};

/** Loads translations for an explicit locale (safe in route handlers and actions). */
export function loadMessages(locale: Locale): Promise<Messages> {
  return loaders[locale]();
}
