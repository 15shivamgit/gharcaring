import Link from "next/link";
import { AlertTriangle, CheckCircle2, Circle } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { getCatalog } from "@/lib/catalog/cached";
import { localized } from "@/lib/catalog/model";
import { listActiveAreas } from "@/lib/data/areas";
import type { OwnApplication } from "@/lib/data/mechanics";
import { ONBOARDING_STEPS, hasPayoutDetails, type OnboardingStep } from "@/lib/mechanics/application";
import type { WizardTarget } from "@/lib/mechanics/wizard";
import { OnboardingHeader } from "@/components/partner/onboarding-header";
import { PersonalStep } from "@/components/partner/personal-step";
import { SkillsStep } from "@/components/partner/skills-step";
import { DocumentsStep } from "@/components/partner/documents-step";
import { PayoutStep } from "@/components/partner/payout-step";
import { SubmitApplication } from "@/components/partner/submit-application";
import { DeleteAccountLink } from "@/components/account/delete-account-link";

/*
 * The registration wizard's screens (P3-T02/T03, 08-screens §1.4), shared by the partner's own
 * wizard (/partner/onboarding) and staff registering a mechanic for them (/admin/partners/new,
 * P3-T14). The page loads the application through its own guard and passes where the wizard runs.
 */

type ScreenProps = { application: OwnApplication; target: WizardTarget; locale: Locale; t: Messages };

/** Step 1: selfie, name, experience, languages. */
export function PersonalScreen({ application, target, t }: ScreenProps) {
  const selfie = application.documents.find((d) => d.docType === "selfie");
  return (
    <div className="space-y-6">
      <OnboardingHeader step="personal" t={t.partner.onb} />
      <p className="text-sm text-ink-muted">{t.partner.onb.savedNote}</p>
      <PersonalStep
        target={target}
        initial={{
          fullName: application.fullName ?? "",
          experienceYears: application.experienceYears,
          languages: application.languages,
          selfieFileId: selfie?.fileId ?? null,
          selfieNote: selfie?.status === "rejected" ? (selfie.reviewNote ?? "") : null,
        }}
        t={t.partner.onb}
        te={t.errors}
      />
    </div>
  );
}

/** Step 2: skills, base city, travel radius. */
export async function SkillsScreen({ application, target, locale, t }: ScreenProps) {
  const [catalog, areas] = await Promise.all([getCatalog(), listActiveAreas()]);
  return (
    <div className="space-y-6">
      <OnboardingHeader step="skills" backHref={`${target.base}/personal`} t={t.partner.onb} />
      <SkillsStep
        target={target}
        services={catalog.map((s) => ({ id: s.id, icon: s.icon, name: localized(s.name, locale) }))}
        cities={[...new Set(areas.map((a) => a.city))]}
        initial={{ categoryIds: application.skills.map((s) => s.categoryId), baseCity: application.baseCity, serviceRadiusKm: application.serviceRadiusKm }}
        t={t.partner.onb}
        te={t.errors}
      />
    </div>
  );
}

/** Step 3: ID kind, ID photos, optional certificate. */
export function DocumentsScreen({ application, target, t }: ScreenProps) {
  const docs = Object.fromEntries(
    application.documents
      .filter((d) => d.docType !== "selfie")
      .map((d) => [d.docType, { fileId: d.fileId, status: d.status, note: d.reviewNote }]),
  );
  return (
    <div className="space-y-6">
      <OnboardingHeader step="documents" backHref={`${target.base}/skills`} t={t.partner.onb} />
      <DocumentsStep target={target} initial={{ idKind: application.idKind, docs }} t={t.partner.onb} te={t.errors} />
    </div>
  );
}

/** Step 4: UPI ID or bank account, optional. */
export function PayoutScreen({ application, target, t }: ScreenProps) {
  const last4 = application.bankAccountNumberLast4;
  return (
    <div className="space-y-6">
      <OnboardingHeader step="payout" backHref={`${target.base}/documents`} t={t.partner.onb} />
      <PayoutStep
        target={target}
        initial={{
          upiId: application.upiId,
          bank: last4 ? { name: application.bankAccountName, last4, ifsc: application.bankIfsc } : null,
        }}
        t={t.partner.onb}
        te={t.errors}
      />
    </div>
  );
}

type Onb = Messages["partner"]["onb"];

/** The last screen: everything entered, an edit link per step, and submit. */
export async function ReviewScreen({ application, target, locale, t }: ScreenProps) {
  const catalog = await getCatalog();
  const onb = t.partner.onb;
  const step = (s: string) => `${target.base}/${s}`;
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
        <div className="space-y-1 rounded-(--radius-lg) border-2 border-amber-800 bg-amber-100 p-4 text-amber-800" data-testid="rejection-reason">
          <p className="flex items-center gap-2 font-bold">
            <AlertTriangle aria-hidden="true" className="size-5 shrink-0" />
            {onb.rejectedTitle}
          </p>
          <p>{application.rejectionReason}</p>
        </div>
      ) : null}

      <p className="text-sm text-ink-muted">{onb.reviewHelp}</p>

      {/* Wide screens: the four steps as a 2 × 2 grid of cards. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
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
      </div>

      {/* lg: Submit (and Delete under it) fill the right column, like Continue on the other steps. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-6 lg:col-start-2">
          <SubmitApplication target={target} missingText={missingText} resubmit={application.status === "rejected"} t={onb} te={t.errors} />
          {/* The partner's own wizard only (not staff registering them): Delete my account (P8-T02). */}
          {/* md: lines up under the Submit button (max-w-md) instead of centring across the page. */}
          {target.mechanicId ? null : (
            <div className="md:max-w-md lg:max-w-none">
              <DeleteAccountLink href={`/${locale}/partner/delete-account`} label={t.account.deleteLink} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ title, href, done, onb, children }: { title: string; href: string; done: boolean; onb: Onb; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 rounded-(--radius-lg) border-2 border-border bg-surface p-4">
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
