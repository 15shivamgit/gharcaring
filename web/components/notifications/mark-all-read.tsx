"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markNotificationsRead } from "@/lib/notifications/client";

/** "Mark all read" (P6-T04): every unread notification, then the list again from the server. */
export function MarkAllRead({ label }: { label: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          if ((await markNotificationsRead()) !== null) router.refresh();
        })
      }
    >
      <CheckCheck aria-hidden="true" />
      {label}
    </Button>
  );
}
