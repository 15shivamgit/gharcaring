import type { InstallPromptText } from "@/components/shared/install-prompt";
import type { Messages } from "@/lib/i18n/messages";

/** The install prompt's text for the "GharCare Partner" app (P3-T12): the customer copy, retitled. */
export function partnerInstallText(t: Messages): InstallPromptText {
  return { ...t.install, title: t.install.partnerTitle, body: t.install.partnerBody };
}
