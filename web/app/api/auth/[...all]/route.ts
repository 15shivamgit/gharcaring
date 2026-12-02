import { getAuth } from "@/lib/auth/config";

// Better Auth endpoints (/api/auth/phone-number/send-otp, /verify, /get-session, /sign-out, …).
export function GET(request: Request) {
  return getAuth().handler(request);
}

export function POST(request: Request) {
  return getAuth().handler(request);
}
