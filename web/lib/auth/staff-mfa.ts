import "server-only";
import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { deleteSessionCookie } from "better-auth/cookies";
import { generateRandomString } from "better-auth/crypto";
import { MFA_CHALLENGE_SECONDS } from "./mfa-rules";

/*
 * Staff two-step sign-in (P8-T04, guides/05 §4.1). Better Auth's two-factor plugin only steps in
 * after password sign-ins; GharCare signs in with a phone OTP. This plugin does the same thing after
 * `/phone-number/verify` for an account with two-step sign-in on: the new session is removed and a
 * short two-factor challenge (the plugin's own cookie and verification rows, so its per-challenge
 * attempt limit and account lockout apply) replaces it. The browser then goes to /login/two-factor.
 */

/** The two-factor plugin's challenge cookie (better-auth/dist/plugins/two-factor/constant.mjs). */
const TWO_FACTOR_COOKIE = "two_factor";

export function staffMfaChallenge(): BetterAuthPlugin {
  return {
    id: "gharcare-staff-mfa",
    hooks: {
      after: [
        {
          matcher: (context) => context.path === "/phone-number/verify",
          handler: createAuthMiddleware(async (ctx) => {
            const created = ctx.context.newSession;
            if (!created || !(created.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled) return;
            deleteSessionCookie(ctx, true);
            await ctx.context.internalAdapter.deleteSession(created.session.token);
            ctx.context.setNewSession(null);
            const expiresAt = new Date(Date.now() + MFA_CHALLENGE_SECONDS * 1000);
            const identifier = `2fa-${generateRandomString(20)}`;
            await ctx.context.internalAdapter.createVerificationValue({ value: created.user.id, identifier, expiresAt });
            await ctx.context.internalAdapter.createVerificationValue({ value: "0", identifier: `2fa-attempts-${identifier}`, expiresAt });
            const cookie = ctx.context.createAuthCookie(TWO_FACTOR_COOKIE, { maxAge: MFA_CHALLENGE_SECONDS });
            await ctx.setSignedCookie(cookie.name, identifier, ctx.context.secret, cookie.attributes);
            return ctx.json({ twoFactorRedirect: true });
          }),
        },
      ],
    },
  };
}
