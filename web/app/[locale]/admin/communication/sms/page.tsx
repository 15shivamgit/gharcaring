import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { readSmsConfig } from "@/lib/sms/config";
import { SMS_TEMPLATES, SMS_TEMPLATE_VARS } from "@/lib/sms/templates";
import { CommsTabs } from "@/components/admin/comms-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.comms.tabs.sms} · ${t.admin.title}` };
}

/**
 * Communication → SMS (AC-T08, 09 §6.6), read-only: each DLT template, its variables and the
 * MSG91 template IDs set on this server (DLT text can't change here).
 */
export default async function AdminCommsSmsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("comms.templates", locale);
  const config = readSmsConfig();
  const c = t.admin.comms;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{c.title}</h1>
      <CommsTabs actor={actor} base={`/${locale}/admin/communication`} current="sms" t={c} />
      <p className="text-sm text-ink-muted">{c.smsIntro}</p>
      {config ? null : <p className="rounded-md bg-amber-100 p-3 text-sm font-semibold text-amber-800">{c.smsKeyMissing}</p>}
      <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-navy-50 text-left">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                {c.smsTemplate}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {c.smsVars}
              </th>
              <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
                {c.smsEn}
              </th>
              <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
                {c.smsHi}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {SMS_TEMPLATES.map((template) => {
              const ids = config?.templates[template];
              return (
                <tr key={template} data-template={template}>
                  <td className="px-3 py-2 font-semibold">{t.admin.sms.templates[template]}</td>
                  <td className="px-3 py-2 font-mono text-xs">{SMS_TEMPLATE_VARS[template].map((v) => `{#${v}#}`).join(" ")}</td>
                  <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{ids?.en ?? <span className="font-sans text-ink-muted">{c.notSet}</span>}</td>
                  <td className="px-3 py-2 font-mono text-xs">{ids?.hi ?? <span className="font-sans text-ink-muted">{ids ? c.smsHiFallback : c.notSet}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
