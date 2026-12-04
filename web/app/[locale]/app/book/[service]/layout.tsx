import { WizardExitTracker } from "@/components/booking/step-viewed";

/** Booking wizard shell: stays mounted across steps 1–3 so leaving the wizard can be counted (P2-T15). */
export default function BookWizardLayout({ children }: LayoutProps<"/[locale]/app/book/[service]">) {
  return (
    <>
      <WizardExitTracker />
      {children}
    </>
  );
}
