"use client";

import { useEffect, useState } from "react";
import { fmt } from "@/lib/i18n/format";
import type { Messages } from "@/lib/i18n/messages";
import { loadDraft } from "@/lib/booking/draft";
import { listPhotos } from "@/lib/booking/photo-store";
import { useHydrated } from "@/lib/hooks/use-hydrated";

/** What the customer picked in step 1, shown on later steps. */
export function DraftSummary({ service, labels, t }: { service: string; labels: Record<string, string>; t: Messages["book"] }) {
  const hydrated = useHydrated();
  if (!hydrated) return null;
  return <Summary service={service} labels={labels} t={t} />;
}

function Summary({ service, labels, t }: { service: string; labels: Record<string, string>; t: Messages["book"] }) {
  const [draft] = useState(() => loadDraft(service));
  const [photos, setPhotos] = useState(0);
  useEffect(() => {
    listPhotos(service)
      .then((list) => setPhotos(list.length))
      .catch(() => {});
  }, [service]);
  const problem = [...draft.issues.map((i) => labels[i] ?? i), draft.note.trim()].filter(Boolean).join(" · ");
  return (
    <dl className="space-y-1 text-sm" data-testid="draft-summary">
      <dt className="font-semibold">{t.summaryProblem}</dt>
      <dd className="text-ink-muted">{problem || "—"}</dd>
      <dd className="text-ink-muted">{fmt(t.summaryPhotos, { count: photos })}</dd>
    </dl>
  );
}
