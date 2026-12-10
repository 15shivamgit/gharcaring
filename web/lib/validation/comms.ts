import { z } from "zod";
import { SITE_PATH } from "@/lib/notifications/catalog";

/*
 * Input rules for Communication (AC-T08, 09 §6.6): a notification template draft and a broadcast.
 * Texts are trimmed; both languages are required.
 */

const text = (max: number) =>
  z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1, "required").max(max, "tooLong"));

export const templateInput = z
  .object({
    titleEn: text(80),
    titleHi: text(80),
    bodyEn: text(240),
    bodyHi: text(240),
    note: z
      .string()
      .transform((s) => s.trim())
      .pipe(z.string().max(200, "tooLong"))
      .optional(),
  })
  .strict();
export type TemplateInput = z.output<typeof templateInput>;

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

const audienceFields = {
  to: z.enum(["customers", "partners"]),
  cities: z.array(z.string().trim().min(1).max(64)).max(50).default([]),
  skills: z.array(uuid).max(20).default([]),
};

/** Just the audience (the estimate on the form). */
export const audienceInput = z.object(audienceFields).strip();

export const broadcastInput = z
  .object({
    ...audienceFields,
    titleEn: text(60),
    titleHi: text(60),
    bodyEn: text(200),
    bodyHi: text(200),
    link: z
      .string()
      .transform((s) => s.trim())
      .pipe(z.union([z.literal(""), z.string().max(200, "tooLong").regex(SITE_PATH, "badLink")]))
      .optional(),
    // ISO time, or absent = now.
    sendAt: z.iso.datetime({ offset: true }).optional(),
  })
  .strict()
  .refine((v) => v.to === "partners" || v.skills.length === 0, { message: "skillsForPartners", path: ["skills"] });
export type BroadcastInput = z.output<typeof broadcastInput>;

