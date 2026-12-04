import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Circle } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { getCatalog } from "@/lib/catalog/cached";
import { localized } from "@/lib/catalog/model";
import { ONBOARDING_STEPS, hasPayoutDetails, type OnboardingStep } from "@/lib/mechanics/application";
import { editableApplication } from "@/lib/mechanics/onboarding-page";
import { OnboardingHeader } from "@/components/partner/onboarding-header";
import { SubmitApplication } from "@/components/partner/submit-application";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.onb.reviewTitle };
}

type Onb = Messages["partner"]["onb"];

/** The last wizard screen (P3-T03): everything entered, an edit link per step, and submit. */
export default async function OnboardingReviewPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const application = await editableApplication(locale); // session first, as on the skills step
  const catalog = await getCatalog();
  const onb = t.partner.onb;
  const step = (s: string) => `/${locale}/partner/onboarding/${s}`;
  const doc = (type: string) => application.documents.find((d) => d.docType === type);
  const selfie = doc("selfie");
  const skillNames = application.skills
    .map((s) => catalog.find((c) => c.id === s.categoryId))
    .filter((c) => c !== undefined)
    .map((c) => localized(c.name, locale));
  const kind = application.idKind ? onb.idKinds[application.idKind] : null;
  const idPhotos = [
    { type: "id_front", label: kind ? fmt(onb.docFront, { kind }) : null },
    { type: "id_back", label: kind ? fmt(onb.docBack, { kind }) : null },
    { type: "certificate", label: onb.certificateTitle },
  ]
    .map((p) => ({ ...p, doc: doc(p.type) }))
    .filter((p) => p.doc && p.label);
  const done = (s: OnboardingStep) =>
    s === "payout" ? hasPayoutDetails(application) : !ONBOARDING_STEPS.find((x) => x.key === s)!.items.some((i) => application.missing.includes(i));
  const missingText = application.missing.length
    ? `${onb.missingTitle} ${application.missing.map((m) => onb.missing[m]).join(", ")}`
    : null;

  return (
    <div className="space-y-6">
      <OnboardingHeader step="review" backHref={step("payout")} t={onb} />

      {application.status === "rejected" && application.rejectionReason ? (
        <div className="space-y-1 rounded-[var(--radius-lg)] border-2 border-amber-800 bg-amber-100 p-4 text-amber-800" data-testid="rejection-reason">
          <p className="flex items-center gap-2 font-bold">
            <AlertTriangle aria-hidden="true" className="size-5 shrink-0" />
            {onb.rejectedTitle}
          </p>
          <p>{application.rejectionReason}</p>
        </div>
      ) : null}

      <p className="text-sm text-ink-muted">{onb.reviewHelp}</p>

      <Section title={onb.steps.personal} href={step("personal")} done={done("personal")} onb={onb}>
        <div className="flex items-center gap-4">
          {selfie ? (
            // eslint-disable-next-line @next/next/no-img-element -- private, no-store file
            <img src={`/api/files/${selfie.fileId}`} alt={onb.photoAlt} className="size-16 shrink-0 rounded-full border-2 border-border object-cover" />
          ) : null}
          <dl className="min-w-0 space-y-0.5">
            <dt className="sr-only">{onb.name}</dt>
            <dd className="text-lg font-semibold">{application.fullName}</dd>
            <dt className="sr-only">{onb.experience}</dt>
            <dd>{application.experienceYears === null ? "—" : fmt(onb.years, { n: application.experienceYears })}</dd>
            <dt className="sr-only">{onb.languages}</dt>
            <dd className="text-ink-muted">{application.languages.map((l) => onb.languageNames[l as keyof Onb["languageNames"]] ?? l).join(", ")}</dd>
          </dl>
        </div>
      </Section>

      <Section title={onb.steps.skills} href={step("skills")} done={done("skills")} onb={onb}>
        <p className="font-semibold">{skillNames.join(", ") || "—"}</p>
        <p className="text-ink-muted">{application.baseCity ? fmt(onb.radiusSummary, { city: application.baseCity, km: application.serviceRadiusKm }) : "—"}</p>
      </Section>

      <Section title={onb.steps.documents} href={step("documents")} done={done("documents")} onb={onb}>
        <p className="font-semibold">{kind ?? "—"}</p>
        {idPhotos.length ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {idPhotos.map((p) => (
              <li key={p.type} className="space-y-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- private, no-store file */}
                <img src={`/api/files/${p.doc!.fileId}`} alt={p.label!} className="h-20 w-full rounded-[10px] border-2 border-border object-cover" />
                <p className="text-xs text-ink-muted">{p.label}</p>
              </li>
            ))}
          </ul>
        ) : null}
      </Section>

      <Section title={onb.steps.payout} href={step("payout")} done={done("payout")} onb={onb}>
        {application.upiId ? (
          <p className="font-semibold">{fmt(onb.upiSaved, { upi: application.upiId })}</p>
        ) : application.bankAccountNumberLast4 ? (
          <>
            <p className="font-semibold">{application.bankAccountName}</p>
            <p className="text-ink-muted tabular-nums">{fmt(onb.bankSaved, { last4: application.bankAccountNumberLast4, ifsc: application.bankIfsc ?? "" })}</p>
          </>
        ) : (
          <p className="text-ink-muted">{onb.payoutNone}</p>
        )}
      </Section>

      <SubmitApplication locale={locale} missingText={missingText} resubmit={application.status === "rejected"} t={onb} te={t.errors} />
    </div>
  );
}

function Section({ title, href, done, onb, children }: { title: string; href: string; done: boolean; onb: Onb; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 rounded-[var(--radius-lg)] border-2 border-border bg-surface p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          {done ? <CheckCircle2 aria-hidden="true" className="size-5 text-green-700" /> : <Circle aria-hidden="true" className="size-5 text-ink-subtle" />}
          {title}
        </h2>
        <Link
          href={href}
          aria-label={fmt(onb.editSection, { section: title })}
          className="inline-flex min-h-11 items-center rounded-[10px] px-3 font-semibold text-navy-700 hover:bg-navy-50"
        >
          {onb.edit}
        </Link>
      </div>
      {children}
    </section>
  );
}
