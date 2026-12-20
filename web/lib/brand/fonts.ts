import { Mulish } from "next/font/google";

/**
 * Website heading font (`font-heading`, guides/03 §4): loaded only by the website and sign-in
 * layouts, never by the apps or the admin. One declaration, so both layouts share the same file.
 */
export const mulish = Mulish({ subsets: ["latin"], weight: ["700", "800"], display: "swap", variable: "--font-mulish" });
