"use client";

import { useEffect } from "react";
import { useParams } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reportClientError } from "@/lib/monitoring/client";

// Error boundaries are client components, so the two strings live here.
const TEXT = {
  en: {
    title: "Something went wrong",
    body: "Please try again. If it keeps happening, contact support.",
    retry: "Try again",
  },
  hi: {
    title: "कुछ गड़बड़ हो गई",
    body: "कृपया फिर से कोशिश करें। बार-बार हो तो सपोर्ट से संपर्क करें।",
    retry: "फिर से कोशिश करें",
  },
};

export default function LocaleError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const params = useParams<{ locale?: string }>();
  const t = params?.locale === "hi" ? TEXT.hi : TEXT.en;

  useEffect(() => {
    console.error(error);
    // A server error (with a digest) was reported by the server already (P8-T08).
    if (!error.digest) reportClientError(error, "boundary");
  }, [error]);

  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-16 text-center">
      <span className="grid size-14 place-items-center rounded-full bg-red-50 text-red-600">
        <AlertTriangle aria-hidden="true" className="size-7" />
      </span>
      <h1 className="text-xl font-bold">{t.title}</h1>
      <p className="text-ink-muted">{t.body}</p>
      <Button onClick={() => retry()}>{t.retry}</Button>
    </div>
  );
}
