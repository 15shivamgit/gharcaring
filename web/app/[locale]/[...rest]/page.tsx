import { notFound } from "next/navigation";

/** Sends unknown paths under /en or /hi to the localized not-found page. */
export default function CatchAll() {
  notFound();
}
