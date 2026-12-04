import type { DocumentStatus, DocumentType, IdKind, MechanicStatus } from "@/lib/db/schema/enums";

/*
 * What a technician's application still needs before it can be submitted (P3-T01,
 * 03-data-model `mechanic_documents`). Pure, so the service and the wizard's checklist agree.
 */

/** In wizard order: step 1 personal (with the selfie), step 2 skills & area, step 3 documents. */
export const MISSING_ITEMS = [
  "name",
  "experience",
  "languages",
  "selfie",
  "skills",
  "baseCity",
  "idKind",
  "id_front",
  "id_back",
] as const;
export type MissingItem = (typeof MISSING_ITEMS)[number];

/** The onboarding wizard (P3-T02/T03, 08-screens §1.4): which missing items each step fills. */
export const ONBOARDING_STEPS = [
  { key: "personal", items: ["name", "experience", "languages", "selfie"] },
  { key: "skills", items: ["skills", "baseCity"] },
  { key: "documents", items: ["idKind", "id_front", "id_back"] },
  { key: "payout", items: [] },
] as const satisfies readonly { key: string; items: readonly MissingItem[] }[];
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number]["key"];

/** Where "continue registration" lands: the first step with something missing (else documents → payout come next). */
export function firstIncompleteStep(missing: readonly MissingItem[]): OnboardingStep {
  const step = ONBOARDING_STEPS.find((s) => s.items.some((i) => missing.includes(i)));
  return step?.key ?? "payout";
}

export function stepNumber(step: OnboardingStep): number {
  return ONBOARDING_STEPS.findIndex((s) => s.key === step) + 1;
}

/** The application can be edited (profile, skills, documents) only before review or after a rejection. */
export const EDITABLE_STATUSES: readonly MechanicStatus[] = ["draft", "rejected"];

export function isEditable(status: MechanicStatus): boolean {
  return EDITABLE_STATUSES.includes(status);
}

/** Required document types for an ID kind: PAN has nothing on the back. */
export function requiredDocuments(idKind: IdKind | null): DocumentType[] {
  return idKind === "pan" ? ["id_front", "selfie"] : ["id_front", "id_back", "selfie"];
}

export type ApplicationState = {
  fullName: string | null;
  experienceYears: number | null;
  baseCity: string | null;
  languages: readonly string[];
  idKind: IdKind | null;
  skillCount: number;
  documents: readonly { docType: DocumentType; status: DocumentStatus }[];
};

/** Missing items, in wizard order. A document staff rejected counts as missing until re-uploaded. */
export function applicationMissing(a: ApplicationState): MissingItem[] {
  const missing: MissingItem[] = [];
  const lacks = (type: DocumentType) => {
    const doc = a.documents.find((d) => d.docType === type);
    return !doc || doc.status === "rejected";
  };
  const required = requiredDocuments(a.idKind);
  if (!a.fullName?.trim()) missing.push("name");
  if (a.experienceYears === null) missing.push("experience");
  if (a.languages.length === 0) missing.push("languages");
  if (lacks("selfie")) missing.push("selfie");
  if (a.skillCount === 0) missing.push("skills");
  if (!a.baseCity) missing.push("baseCity");
  if (!a.idKind) missing.push("idKind");
  if (required.includes("id_front") && lacks("id_front")) missing.push("id_front");
  if (required.includes("id_back") && lacks("id_back")) missing.push("id_back");
  return missing;
}
