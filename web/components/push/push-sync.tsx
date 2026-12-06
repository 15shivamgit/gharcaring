"use client";

import type { PushApp } from "@/lib/db/schema/enums";
import { usePush } from "@/lib/hooks/use-push";

/** Re-saves this phone's subscription once per visit while notifications are on (P6-T02). */
export function PushSync({ publicKey, app, userId }: { publicKey: string; app: PushApp; userId: string }) {
  usePush({ publicKey, app, userId, sync: true });
  return null;
}
