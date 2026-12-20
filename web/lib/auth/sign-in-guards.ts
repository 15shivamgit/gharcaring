import "server-only";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { attachSignInIdentity } from "@/lib/services/sign-in-identities";
import { normaliseLoginEmail } from "./email";

/*
 * GharCare's rules around Better Auth's e-mail and phone endpoints (P8-T16, ADR-038, guides/05 §4):
 *
 * - Before the e-mail-code endpoints: the address must be a usable sign-in address (ASCII, ≤ 200
 *   characters, not a `.invalid` placeholder), only `sign-in` codes are sent, and a body with other
 *   fields (a name or picture from the browser, extra user fields) is refused.
 * - After a phone OTP succeeds: if the browser was signed in with an e-mail / Google identity that
 *   has no number yet, that identity is attached to the number's account (never a staff account).
 */

const EMAIL_PATHS = new Set(["/email-otp/send-verification-otp", "/sign-in/email-otp"]);

/** The Better Auth e-mail-code endpoints GharCare doesn't use (no passwords, no e-mail change). */
export const EMAIL_OTP_DISABLED_PATHS = [
  "/email-otp/check-verification-otp",
  "/email-otp/verify-email",
  "/email-otp/request-password-reset",
  "/email-otp/reset-password",
  "/forget-password/email-otp",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
  // Google is attached through the phone step only (lib/services/sign-in-identities.ts).
  "/link-social",
] as const;

function invalidEmail(): APIError {
  return new APIError("BAD_REQUEST", { message: "Enter a valid e-mail address.", code: "INVALID_EMAIL" });
}

export function signInGuards(): BetterAuthPlugin {
  return {
    id: "gharcare-sign-in-guards",
    hooks: {
      before: [
        {
          matcher: (context) => EMAIL_PATHS.has(context.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const body = (ctx.body ?? {}) as Record<string, unknown>;
            const sending = ctx.path === "/email-otp/send-verification-otp";
            const allowed = sending ? ["email", "type"] : ["email", "otp"];
            if (Object.keys(body).some((key) => !allowed.includes(key))) throw invalidEmail();
            const email = normaliseLoginEmail(body.email);
            if (!email) throw invalidEmail();
            if (sending && body.type !== "sign-in") throw invalidEmail();
            return { context: { body: { ...body, email } } };
          }),
        },
      ],
      after: [
        {
          matcher: (context) => context.path === "/phone-number/verify",
          handler: createAuthMiddleware(async (ctx) => {
            if (isAPIError(ctx.context.returned)) return;
            const phone = (ctx.body as { phoneNumber?: unknown } | undefined)?.phoneNumber;
            if (typeof phone !== "string") return;
            // The session the browser came with (the request's cookie, not the new one).
            const token = await ctx.getSignedCookie(ctx.context.authCookies.sessionToken.name, ctx.context.secret);
            if (!token) return;
            const before = await ctx.context.internalAdapter.findSession(token);
            const fromUser = before?.user as { id: string; phoneNumber?: string | null } | undefined;
            if (!fromUser || fromUser.phoneNumber) return;
            const target = (await ctx.context.adapter.findOne({ model: "user", where: [{ field: "phoneNumber", value: phone }] })) as { id: string } | null;
            if (!target) return;
            try {
              await attachSignInIdentity(fromUser.id, target.id);
            } catch (error) {
              // The sign-in itself worked; the identity stays unattached (purged after 7 days).
              console.error(`[auth] sign-in identity not attached: ${error instanceof Error ? error.name : "error"}`);
            }
          }),
        },
      ],
    },
  };
}
