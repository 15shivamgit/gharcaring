import Link from "next/link";
import type { MenuLink } from "@/lib/cms/menus";
import { cn } from "@/lib/utils/cn";

/*
 * One menu link (AC-T19, 09 §7.10): a site page through next/link, an outside address as a plain
 * link; "open in a new tab" adds rel and a hidden "(opens in a new tab)"; the "New" badge.
 */

export type MenuLinkLabels = { newTab: string; badge: string };

export function MenuAnchor({ link, t, className }: { link: MenuLink; t: MenuLinkLabels; className?: string }) {
  const body = (
    <>
      {link.label}
      {/* A real space: screen readers would read "CareersNew" across a margin. */}
      {link.badge ? " " : null}
      {link.badge ? <span className="ms-1 rounded-full bg-orange-500 px-1.5 py-0.5 align-middle text-[0.65rem] leading-none font-bold text-on-accent uppercase">{t.badge}</span> : null}
      {link.newTab ? " " : null}
      {link.newTab ? <span className="sr-only">{t.newTab}</span> : null}
    </>
  );
  if (link.href === null) return <span className={className}>{body}</span>;
  const tab = link.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {};
  if (link.external) {
    return (
      <a href={link.href} className={className} {...(link.newTab ? tab : { rel: "noopener noreferrer" })}>
        {body}
      </a>
    );
  }
  return (
    <Link href={link.href} prefetch={false} className={cn(className)} {...tab}>
      {body}
    </Link>
  );
}
