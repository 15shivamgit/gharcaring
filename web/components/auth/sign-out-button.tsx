"use client";

import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import { signOutAction } from "@/lib/actions/auth";
import { clearStartCodes } from "@/lib/booking/start-codes";
import { clearSavedBookings } from "@/lib/offline/bookings";
import { PUSH_CHANGE_EVENT, currentPushEndpoint, pushOwner } from "@/lib/push/client";
import { Button, type ButtonProps } from "@/components/ui/button";

/**
 * Sign out (P1-T05). A plain form post: works without JavaScript, ends on the home page. With
 * JavaScript it first clears the start codes and bookings kept on this phone (P3-T11, P6-T08)
 * and sends this phone's push endpoint, so the server removes the subscription (P6-T02).
 */
export function SignOutButton({
  locale,
  label,
  variant = "outline",
  size,
  block,
  className,
  iconOnlyOnPhone = false,
  toLogin = false,
}: {
  locale: string;
  label: string;
  /** Below 640 px only the icon shows; the label stays for screen readers (the admin header, P8-T15). */
  iconOnlyOnPhone?: boolean;
  /** End on the sign-in screen instead of the home page. */
  toLogin?: boolean;
} & Pick<ButtonProps, "variant" | "size" | "block" | "className">) {
  const [endpoint, setEndpoint] = useState("");
  useEffect(() => {
    let live = true;
    const read = () =>
      currentPushEndpoint()
        .then((value) => {
          if (live) setEndpoint(value ?? "");
        })
        .catch(() => undefined);
    void read();
    // Turned on or off on this page (the profile's switch): the endpoint changed.
    window.addEventListener(PUSH_CHANGE_EVENT, read);
    return () => {
      live = false;
      window.removeEventListener(PUSH_CHANGE_EVENT, read);
    };
  }, []);

  return (
    <form
      action={signOutAction}
      onSubmit={() => {
        clearStartCodes();
        clearSavedBookings();
        pushOwner.clear();
      }}
    >
      <input type="hidden" name="locale" value={locale} />
      {toLogin ? <input type="hidden" name="then" value="login" /> : null}
      {endpoint ? <input type="hidden" name="pushEndpoint" value={endpoint} /> : null}
      <Button type="submit" variant={variant} size={size} block={block} className={className}>
        <LogOut aria-hidden="true" />
        {iconOnlyOnPhone ? <span className="max-sm:sr-only">{label}</span> : label}
      </Button>
    </form>
  );
}
