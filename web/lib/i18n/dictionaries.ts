import { locale as localeParam } from "next/root-params";
import { notFound } from "next/navigation";
import { isLocale, type Locale } from "./config";
import { loadMessages, type Messages } from "./messages";

export type { Messages };

/** Current locale from the `[locale]` root segment (Server Components only). */
export async function getLocale(): Promise<Locale> {
  const value = await localeParam();
  if (!isLocale(value)) notFound();
  return value;
}

/** Translations for the current request's locale. Runs only on the server. */
export async function getDictionary(): Promise<Messages> {
  return loadMessages(await getLocale());
}
