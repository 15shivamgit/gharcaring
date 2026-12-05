/**
 * Where the registration wizard runs (P3-T14): the partner's own app, or staff registering a
 * mechanic for them in the admin console. The step components are the same; this tells them
 * where the next step is and whose application they save.
 */
export type WizardTarget = {
  /** Step URLs are `${base}/${step}`. */
  base: string;
  /** Where Submit leads. */
  done: string;
  /** Set when staff fill in this mechanic's application for them. */
  mechanicId?: string;
};

export function selfWizard(locale: string): WizardTarget {
  return { base: `/${locale}/partner/onboarding`, done: `/${locale}/partner` };
}

export function assistedWizard(locale: string, mechanicId: string): WizardTarget {
  return { base: `/${locale}/admin/partners/new/${mechanicId}`, done: `/${locale}/admin/partners/${mechanicId}?onboarded=1`, mechanicId };
}
