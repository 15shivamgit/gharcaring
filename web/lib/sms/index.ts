import "server-only";
import { AppError } from "@/lib/errors";

/**
 * Sends a login OTP by SMS. The MSG91 + DLT implementation lands in P1-T02;
 * until then production refuses to send, and development uses the test OTP (lib/auth/test-otp.ts).
 */
export async function sendOtpSms(_phone: string, _code: string): Promise<void> {
  if (!process.env.MSG91_AUTH_KEY || !process.env.MSG91_TEMPLATE_ID) {
    throw new AppError("SMS_NOT_CONFIGURED", "MSG91 is not configured (P1-T02).");
  }
  throw new AppError("SMS_NOT_CONFIGURED", "MSG91 sending is implemented in P1-T02.");
}
