import type { Metadata } from "next";
import { Search } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { listMedia } from "@/lib/data/cms";
import { MediaGrid, MediaUpload } from "@/components/admin/media-library";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { Button } from "@/components/ui/button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.media.title} · ${t.admin.title}` };
}

/**
 * Website → Media library (AC-T09, 09 §7.1): every site image with its size, alt texts and where
 * it is used; search by name or alt text (`?q=`). `cms.edit`.
 */
export default async function AdminMediaPage({ searchParams }: PageProps<"/[locale]/admin/website/media">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const q = typeof raw.q === "string" ? raw.q.trim().slice(0, 80) : "";
  const items = await listMedia(actor, { q });
  const m = t.admin.media;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">{m.title}</h1>
          <p className="text-sm text-ink-muted">{m.intro}</p>
        </div>
        <MediaUpload t={m} te={t.errors} />
      </div>
      <WebsiteTabs base={`/${locale}/admin/website`} current="media" t={t.admin.websiteTabs} />
      <form role="search" className="flex max-w-md gap-2">
        <label className="sr-only" htmlFor="media-q">
          {m.search}
        </label>
        <input
          id="media-q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder={m.search}
          maxLength={80}
          className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none"
        />
        <Button type="submit" variant="outline" size="sm">
          <Search aria-hidden="true" />
          {m.searchButton}
        </Button>
      </form>
      {items.length ? <MediaGrid items={items.map(({ createdAt: _createdAt, ...item }) => item)} t={m} te={t.errors} /> : <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-center text-sm text-ink-muted">{q ? fmt(m.noMatch, { q }) : m.empty}</p>}
    </div>
  );
}
