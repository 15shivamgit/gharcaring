import { z } from "zod";
import { couponKinds } from "@/lib/db/schema/enums";
import { COUPON_CODE_RE, COUPON_NOTE_MAX, MAX_FLAT_PAISE, isReservedCode, normalizeCode } from "@/lib/coupons/rules";

/*
 * Admin → Coupons form (P9-T01, 06 §17.1). The form sends strings; this turns them into a coupon
 * row's values (₹ → paise, "" → null). Server only (no zod in client bundles).
 */

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const day = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);
const wholeOrEmpty = (max: number) => z.union([z.literal(""), z.string().regex(/^\d{1,7}$/).refine((s) => Number(s) >= 1 && Number(s) <= max)]);

export const couponForm = z
  .object({
    code: z
      .string()
      .transform(normalizeCode)
      .pipe(z.string().regex(COUPON_CODE_RE).refine((c) => !isReservedCode(c), "reserved")),
    kind: z.enum(couponKinds),
    amountRupees: wholeOrEmpty(MAX_FLAT_PAISE / 100),
    percent: wholeOrEmpty(100),
    maxRupees: wholeOrEmpty(MAX_FLAT_PAISE / 100),
    categoryIds: z.array(uuid).max(50).default([]),
    validFrom: day.default(""),
    validUntil: day.default(""),
    maxUses: wholeOrEmpty(1_000_000).default(""),
    firstBookingOnly: z.boolean().default(false),
    note: z
      .string()
      .default("")
      .transform((s) => s.trim())
      .pipe(z.string().max(COUPON_NOTE_MAX)),
    active: z.boolean().default(true),
  })
  .superRefine((f, ctx) => {
    if (f.kind === "flat" && !f.amountRupees) ctx.addIssue({ code: "custom", path: ["amountRupees"], message: "required" });
    if (f.kind === "percent" && !f.percent) ctx.addIssue({ code: "custom", path: ["percent"], message: "required" });
    if (f.validFrom && f.validUntil && f.validUntil < f.validFrom) ctx.addIssue({ code: "custom", path: ["validUntil"], message: "order" });
  });

export type CouponFormInput = z.input<typeof couponForm>;

export type CouponValues = {
  code: string;
  kind: (typeof couponKinds)[number];
  value: number;
  maxDiscountPaise: number | null;
  categoryIds: string[];
  validFrom: string | null;
  validUntil: string | null;
  maxUses: number | null;
  firstBookingOnly: boolean;
  note: string | null;
  active: boolean;
};

export function couponFormToValues(f: z.output<typeof couponForm>): CouponValues {
  const flat = f.kind === "flat";
  return {
    code: f.code,
    kind: f.kind,
    value: flat ? Number(f.amountRupees) * 100 : Number(f.percent),
    maxDiscountPaise: !flat && f.maxRupees ? Number(f.maxRupees) * 100 : null,
    categoryIds: [...new Set(f.categoryIds.map((id) => id.toLowerCase()))],
    validFrom: f.validFrom || null,
    validUntil: f.validUntil || null,
    maxUses: f.maxUses ? Number(f.maxUses) : null,
    firstBookingOnly: f.firstBookingOnly,
    note: f.note || null,
    active: f.active,
  };
}

/** The customer's code box: anything up to 40 characters; the coupon rules decide if it's a real code. */
export const couponCodeInput = z
  .string()
  .max(40)
  .nullish()
  .transform((s) => (s ? normalizeCode(s) : null))
  .transform((s) => (s ? s : null));
