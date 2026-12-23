import type { Coupon } from "@/lib/db/schema/coupons";
import type { CouponKind } from "@/lib/db/schema/enums";

/*
 * The Admin → Coupons form's values (P9-T01, 06 §17.1): strings as typed, ₹ not paise. The server
 * turns them into a coupon row (lib/validation/coupons.ts). No zod here: the form is a client bundle.
 */

export type CouponFormValues = {
  code: string;
  kind: CouponKind;
  amountRupees: string;
  percent: string;
  maxRupees: string;
  categoryIds: string[];
  validFrom: string;
  validUntil: string;
  maxUses: string;
  firstBookingOnly: boolean;
  note: string;
  active: boolean;
};

export const EMPTY_COUPON_FORM: CouponFormValues = {
  code: "",
  kind: "flat",
  amountRupees: "",
  percent: "",
  maxRupees: "",
  categoryIds: [],
  validFrom: "",
  validUntil: "",
  maxUses: "",
  firstBookingOnly: false,
  note: "",
  active: true,
};

const rupees = (paise: number | null) => (paise == null ? "" : String(Math.floor(paise / 100)));

export function couponToForm(c: Coupon): CouponFormValues {
  const flat = c.kind === "flat";
  return {
    code: c.code,
    kind: c.kind,
    amountRupees: flat ? rupees(c.value) : "",
    percent: flat ? "" : String(c.value),
    maxRupees: flat ? "" : rupees(c.maxDiscountPaise),
    categoryIds: c.categoryIds,
    validFrom: c.validFrom ?? "",
    validUntil: c.validUntil ?? "",
    maxUses: c.maxUses == null ? "" : String(c.maxUses),
    firstBookingOnly: c.firstBookingOnly,
    note: c.note ?? "",
    active: c.active,
  };
}
