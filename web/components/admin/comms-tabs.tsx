import Link from "next/link";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission, type Permission } from "@/lib/auth/permissions";
import type { Messages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils/cn";

export type CommsTab = "notifications" | "sms" | "broadcasts";

const TABS: { key: CommsTab; path: string; permission: Permission }[] = [
  { key: "notifications", path: "", permission: "comms.templates" },
  { key: "sms", path: "/sms", permission: "comms.templates" },
  { key: "broadcasts", path: "/broadcasts", permission: "comms.broadcast" },
];

/** The Communication tabs (AC-T08, 09 §6.6): links, only those the staff member may open. */
export function CommsTabs({ actor, base, current, t }: { actor: Actor; base: string; current: CommsTab; t: Messages["admin"]["comms"] }) {
  const tabs = TABS.filter((tab) => hasPermission(actor, tab.permission));
  return (
    <nav aria-label={t.title} className="flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={`${base}${tab.path}`}
          aria-current={tab.key === current ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-4 py-2 text-sm font-semibold whitespace-nowrap",
            tab.key === current ? "border-navy-700 text-navy-700" : "border-transparent text-ink-muted hover:text-ink",
          )}
        >
          {t.tabs[tab.key]}
        </Link>
      ))}
    </nav>
  );
}
