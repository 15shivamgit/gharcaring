import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { phoneNumber } from "better-auth/plugins";
import { requireDb, type Db } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { account, rateLimit, session, user, verification } from "@/lib/db/schema";
import { ensureProfile } from "@/lib/data/profiles";
import { sendOtpSms } from "@/lib/sms";
import { acceptsTestOtp, getTestOtpConfig } from "./test-otp";
import { isIndianMobileE164, placeholderEmail } from "./phone";

const DAY = 60 * 60 * 24;

/** Better Auth instance (ADR-030 §5): phone OTP only, sessions in MySQL. */
export function createAuth(db: Db) {
  const testOtp = getTestOtpConfig();

  return betterAuth({
    appName: "GharCare",
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    // Origins allowed to call the auth endpoints (CSRF check).
    trustedOrigins: [process.env.BETTER_AUTH_URL, process.env.NEXT_PUBLIC_SITE_URL].filter(
      (o): o is string => Boolean(o),
    ),
    database: drizzleAdapter(db, {
      provider: "mysql",
      schema: { user, session, account, verification, rateLimit },
    }),
    emailAndPassword: { enabled: false },
    session: {
      // Customers log in once and stay logged in for months (05-external-services §3).
      expiresIn: 90 * DAY,
      updateAge: DAY,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    rateLimit: {
      // Off in development; `AUTH_RATE_LIMIT=off` lets Playwright run against a production build.
      enabled: process.env.NODE_ENV === "production" && process.env.AUTH_RATE_LIMIT !== "off",
      storage: "database",
      modelName: "rateLimit",
      // Per-IP limits; per-phone limits are added in P1-T02.
      customRules: {
        "/phone-number/send-otp": { window: 60 * 60, max: 20 },
        "/phone-number/verify": { window: 15 * 60, max: 10 },
      },
    },
    advanced: {
      cookiePrefix: "gharcare",
      database: { generateId: () => uuidv7() },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (created) => {
            const phone = (created as { phoneNumber?: string | null }).phoneNumber;
            if (phone) await ensureProfile(created.id, phone);
          },
        },
      },
    },
    plugins: [
      phoneNumber({
        otpLength: 6,
        expiresIn: 10 * 60,
        allowedAttempts: 5,
        phoneNumberValidator: isIndianMobileE164,
        signUpOnVerification: {
          getTempEmail: placeholderEmail,
          getTempName: (phone) => phone,
        },
        sendOTP: async ({ phoneNumber: phone, code }) => {
          if (testOtp) {
            if (process.env.NODE_ENV === "development") {
              console.info(`[auth] test OTP mode — no SMS sent to ${phone.slice(0, 5)}*****`);
            }
            return;
          }
          await sendOtpSms(phone, code);
        },
        // Only defined in test-OTP mode; otherwise Better Auth checks the real code + attempts.
        verifyOTP: testOtp
          ? ({ phoneNumber: phone, code }) => acceptsTestOtp(testOtp, phone, code)
          : undefined,
      }),
      nextCookies(), // must stay last
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as { gharcareAuth?: Auth };

/** Lazily created so builds and pages without a database still work. */
export function getAuth(): Auth {
  globalForAuth.gharcareAuth ??= createAuth(requireDb());
  return globalForAuth.gharcareAuth;
}
