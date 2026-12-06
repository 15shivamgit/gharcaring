import type { PushApp } from "@/lib/db/schema/enums";
import { getSession } from "@/lib/auth/session";
import { vapidPublicKey } from "@/lib/push/vapid";
import { PushSync } from "./push-sync";

/** In the customer, partner and admin layouts (inside Suspense): the sync, when signed in and push is set up. */
export async function PushSyncGate({ app }: { app: PushApp }) {
  const session = await getSession(); // session first: keeps the build away from env and the DB
  const publicKey = vapidPublicKey();
  if (!session || !publicKey) return null;
  return <PushSync publicKey={publicKey} app={app} userId={session.actor.userId} />;
}
