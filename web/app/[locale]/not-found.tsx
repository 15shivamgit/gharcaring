import Link from "next/link";
import { SearchX } from "lucide-react";

/** Localized 404 (rendered inside the [locale] root layout). */
export default function NotFound() {
  return (
    <main id="main" className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <span className="grid size-14 place-items-center rounded-full bg-navy-50 text-navy-700">
        <SearchX aria-hidden="true" className="size-7" />
      </span>
      <h1 className="text-xl font-bold">Page not found · पेज नहीं मिला</h1>
      <Link href="/" className="font-semibold text-navy-700 underline">
        GharCare home · होम
      </Link>
    </main>
  );
}
