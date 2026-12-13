// A tiny stand-in for Razorpay's Orders API, for e2e only (P7-T02, 05 §6.2). The e2e server
// points RAZORPAY_API_URL here (accepted only with a test key and a local address). It checks the
// Basic auth against the e2e test key and echoes the order back, like Razorpay does. Refunds
// (P7-T08, 05 §6.4): POST /v1/payments/{id}/refund answers a `pending` refund; the test then sends
// Razorpay's `refund.processed` webhook itself.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";

const PORT = Number(process.env.FAKE_RAZORPAY_PORT ?? 3299);
const AUTH = `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64")}`;
const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const id = (prefix) => prefix + [...randomBytes(14)].map((b) => ALNUM[b % ALNUM.length]).join("");

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true });
  const refundOf = req.method === "POST" ? /^\/v1\/payments\/(pay_[A-Za-z0-9]+)\/refund$/.exec(req.url ?? "") : null;
  if (req.method !== "POST" || (req.url !== "/v1/orders" && !refundOf)) return send(res, 404, { error: { code: "NOT_FOUND" } });
  if (req.headers.authorization !== AUTH) return send(res, 401, { error: { code: "BAD_REQUEST_ERROR", description: "Authentication failed" } });
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    try {
      if (refundOf) {
        const { amount, notes } = JSON.parse(raw);
        if (!Number.isInteger(amount) || amount < 100) return send(res, 400, { error: { code: "BAD_REQUEST_ERROR" } });
        return send(res, 200, { id: id("rfnd_"), entity: "refund", amount, currency: "INR", payment_id: refundOf[1], notes, status: "pending" });
      }
      const { amount, currency, receipt, notes } = JSON.parse(raw);
      if (!Number.isInteger(amount) || amount < 100 || currency !== "INR") return send(res, 400, { error: { code: "BAD_REQUEST_ERROR" } });
      send(res, 200, { id: id("order_"), entity: "order", amount, amount_paid: 0, currency, receipt, notes, status: "created" });
    } catch {
      send(res, 400, { error: { code: "BAD_REQUEST_ERROR" } });
    }
  });
}).listen(PORT, "127.0.0.1");
