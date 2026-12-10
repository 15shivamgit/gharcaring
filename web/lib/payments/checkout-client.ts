/*
 * Razorpay Checkout in the browser (P7-T02, 05 §6.2). The script is added only when the customer
 * taps "Pay online", once per page life; nothing from Razorpay is in the page bundle before that.
 */

export const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

/** What Checkout hands back after a successful payment; the server checks the signature. */
export type CheckoutSuccess = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };

export type CheckoutOptions = {
  key: string;
  amount: number;
  currency: "INR";
  order_id: string;
  name: string;
  description: string;
  prefill?: { name?: string; contact?: string };
  theme?: { color?: string };
  handler: (response: CheckoutSuccess) => void;
  modal?: { ondismiss?: () => void };
};

export interface CheckoutInstance {
  open(): void;
  on(event: "payment.failed", callback: (response: unknown) => void): void;
}

export type CheckoutConstructor = new (options: CheckoutOptions) => CheckoutInstance;

declare global {
  interface Window {
    Razorpay?: CheckoutConstructor;
  }
}

let loading: Promise<CheckoutConstructor> | null = null;

/** Loads checkout.js (once) and answers its constructor. A failed load can be tried again. */
export function loadCheckout(): Promise<CheckoutConstructor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  loading ??= new Promise<CheckoutConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = CHECKOUT_SRC;
    script.async = true;
    script.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error("checkout missing")));
    script.onerror = () => {
      script.remove();
      reject(new Error("checkout load failed"));
    };
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** Checkout's accent: our navy token, read from the page (colours live in globals.css only). */
export function checkoutColor(): string | undefined {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--color-navy-700").trim();
  return value || undefined;
}
