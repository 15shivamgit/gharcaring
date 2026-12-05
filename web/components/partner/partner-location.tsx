import { Suspense } from "react";
import type { Messages } from "@/lib/i18n/messages";
import { approvedPartnerOnline } from "@/lib/mechanics/partner-routing";
import { LocationBeacon } from "./location-beacon";

/**
 * The last-known location sender for the partner app layout (P4-T06): approved partners only,
 * starting from their saved online state. Who is signed in is request data, so it streams in.
 */
export function PartnerLocation({ t }: { t: Messages["partner"]["location"] }) {
  return (
    <Suspense fallback={null}>
      <Beacon t={t} />
    </Suspense>
  );
}

async function Beacon({ t }: { t: Messages["partner"]["location"] }) {
  const online = await approvedPartnerOnline();
  return online === null ? null : <LocationBeacon initialOnline={online} t={t} />;
}
