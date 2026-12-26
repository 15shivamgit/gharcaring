import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { cn } from "@/lib/utils/cn";
import { Logo } from "@/components/shared/logo";
import { getMenus, getSiteSettings, getTheme } from "@/lib/cms/cached";
import { tagKinds } from "@/lib/consent/consent";
import { CookieChoices } from "@/components/shared/cookie-choices";
import { ColorModeToggle } from "@/components/shared/color-mode-toggle";
import { MenuAnchor } from "./menu-link";

async function currentYear() {
  "use cache";
  return new Date().getFullYear();
}

export async function SiteFooter() {
  const [t, locale, year] = await Promise.all([getDictionary(), getLocale(), currentYear()]);
  // Tagline, about text, contact lines and social links: Website → Site settings (AC-T10).
  const [site, menus, theme] = await Promise.all([getSiteSettings(locale), getMenus(locale), getTheme()]);
  const columns = (["footer_col_1", "footer_col_2", "footer_col_3"] as const).map((key) => ({ key, menu: menus[key] }));
  const labels = { newTab: t.nav.newTab, badge: t.nav.badge };

  return (
    <footer className="mt-auto bg-navy-900 text-white">
      {/* Phones: two columns, so the short link lists (Help, Where we serve) sit side by side; the
          brand block and a long list take the whole row. */}
      <div className="mx-auto grid w-full max-w-7xl grid-cols-2 gap-x-4 gap-y-6 px-4 py-8 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:gap-8 md:px-6">
        <div className="col-span-2 space-y-3 md:col-span-1">
          <div className="flex items-center justify-between gap-3">
            <Logo className="text-white [&_small]:text-[#c1d0df]" tagline={site.tagline} markSrc={theme.logo} />
            {/* Phones: the header has no room for it (guides/03 §2.1). */}
            <ColorModeToggle label={t.common.colorMode} className="sm:hidden" />
          </div>
          <p className="max-w-sm text-sm text-[#c1d0df]">{site.footerText}</p>
          {site.email || site.address || site.hours ? (
            <ul className="space-y-1 text-sm text-[#dbe6f2]" data-testid="footer-contact">
              {site.email ? (
                <li>
                  <a href={`mailto:${site.email}`} className="hover:text-white hover:underline">
                    {site.email}
                  </a>
                </li>
              ) : null}
              {site.address ? <li>{site.address}</li> : null}
              {site.hours ? <li>{site.hours}</li> : null}
            </ul>
          ) : null}
          {site.social.length ? (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label={t.footer.followUs}>
              {site.social.map((s) => (
                <li key={s.name}>
                  <a href={s.href} rel="noopener noreferrer" target="_blank" className="font-semibold text-[#ffb45c] hover:text-white hover:underline">
                    {t.footer.social[s.name]}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {/* Website → Menus → Footer columns 1–3 (AC-T19); today's columns until one is published. */}
        {columns.map(({ key, menu }) =>
          menu.items.length ? (
            <nav key={key} aria-labelledby={`footer-${key}`} data-testid={`footer-${key}`} className={cn("min-w-0", menu.items.length > 6 && "col-span-2 md:col-span-1")}>
              <h2 id={`footer-${key}`} className="mb-3 text-sm font-semibold tracking-wide text-[#ffb45c]">
                {menu.title}
              </h2>
              {/* A long column (the ten services) splits in two, so it isn't twice as tall as the others. */}
              <ul className={cn("text-sm text-[#dbe6f2]", menu.items.length > 6 ? "columns-2 gap-x-4 [&>li]:mb-2 [&>li]:break-inside-avoid" : "space-y-2")}>
                {menu.items.map((item) => (
                  <li key={item.id}>
                    <MenuAnchor link={item} t={labels} className={item.href ? "text-[#dbe6f2] hover:text-white hover:underline" : undefined} />
                  </li>
                ))}
              </ul>
            </nav>
          ) : (
            // Keeps the laptop columns in place; on phones it would leave a hole.
            <div key={key} className="hidden md:block" />
          ),
        )}
      </div>

      <div className="border-t border-white/10">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 py-4 text-xs text-[#c1d0df] md:flex-row md:justify-between md:px-6">
          {/* Website → Menus → Footer bottom (AC-T19): the legal pages (AC-T11) by default. */}
          <nav aria-label={menus.footer_bottom.title || t.footer.legal} className="md:order-last" data-testid="footer-footer_bottom">
            {/* Each link at least 24 px tall (WCAG 2.5.8 target size, P8-T11). */}
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {menus.footer_bottom.items.map((item) => (
                <li key={item.id}>
                  <MenuAnchor link={item} t={labels} className={item.href ? "inline-flex min-h-6 items-center hover:text-white hover:underline" : undefined} />
                </li>
              ))}
              {/* AC-T22: change the cookie answer, only while a tracking tag is set. */}
              {tagKinds(site.tracking).length ? (
                <li>
                  <CookieChoices label={t.cookies.choices} className="inline-flex min-h-6 cursor-pointer items-center hover:text-white hover:underline" />
                </li>
              ) : null}
            </ul>
          </nav>
          <p>{t.footer.note}</p>
          <p>{fmt(t.footer.rights, { year })}</p>
        </div>
      </div>
    </footer>
  );
}
