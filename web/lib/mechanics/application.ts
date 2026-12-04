import type { DocumentStatus, DocumentType, IdKind, MechanicStatus } from "@/lib/db/schema/enums";

/*
 * What a technician's application still needs before it can be submitted (P3-T01,
 * 03-data-model `mechanic_documents`). Pure, so the service and the wizard's checklist agree.
 */

export const MISSING_ITEMS = [
  "name",
  "experience",
  "baseCity",
  "languages",
  "skills",
  "idKind",
  "id_front",
  "id_back",
  "selfie",
] as const;
export type MissingItem = (typeof MISSING_ITEMS)[number];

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
  if (!a.fullName?.trim()) missing.push("name");
  if (a.experienceYears === null) missing.push("experience");
  if (!a.baseCity) missing.push("baseCity");
  if (a.languages.length === 0) missing.push("languages");
  if (a.skillCount === 0) missing.push("skills");
  if (!a.idKind) missing.push("idKind");
  for (const type of requiredDocuments(a.idKind)) {
    const doc = a.documents.find((d) => d.docType === type);
    if (!doc || doc.status === "rejected") missing.push(type as MissingItem);
  }
  return missing;
}
