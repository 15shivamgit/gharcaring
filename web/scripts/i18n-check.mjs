// Fails if en.json and hi.json don't have exactly the same keys (guides/02 §5).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "messages");
const load = (name) => JSON.parse(readFileSync(path.join(dir, `${name}.json`), "utf8"));

function keys(obj, prefix = "") {
  return Object.entries(obj).flatMap(([k, v]) =>
    v !== null && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

const en = new Set(keys(load("en")));
const hi = new Set(keys(load("hi")));
const missingInHi = [...en].filter((k) => !hi.has(k));
const missingInEn = [...hi].filter((k) => !en.has(k));

if (missingInHi.length || missingInEn.length) {
  if (missingInHi.length) console.error("Missing in hi.json:\n  " + missingInHi.join("\n  "));
  if (missingInEn.length) console.error("Missing in en.json:\n  " + missingInEn.join("\n  "));
  process.exit(1);
}
console.log(`i18n OK — ${en.size} keys in both languages.`);
