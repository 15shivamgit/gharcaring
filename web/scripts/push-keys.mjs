// `pnpm push:keys`: a new VAPID key pair for Web Push (P6-T02, 05-external-services §5).
// Paste the three lines into web/.env.local (local) or hPanel → Environment variables (staging /
// prod, one pair per environment). The private key is a secret: never commit it or share it.
// Changing keys later means every phone must turn notifications on again.
import { createECDH } from "node:crypto";

const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
const d = ecdh.getPrivateKey(); // can be < 32 bytes when it starts with zero bytes
console.log(`VAPID_PUBLIC_KEY=${ecdh.getPublicKey().toString("base64url")}`);
console.log(`VAPID_PRIVATE_KEY=${Buffer.concat([Buffer.alloc(32 - d.length), d]).toString("base64url")}`);
console.log("VAPID_SUBJECT=mailto:support@<your-domain>");
