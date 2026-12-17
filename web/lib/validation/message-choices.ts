import { z } from "zod";

/** The two message choices as the service takes them (P8-T01); kept out of lib/privacy so no zod reaches the browser (P8-T06). */
export const messageChoicesInput = z.object({ marketing: z.boolean(), whatsapp: z.boolean() }).strict();
