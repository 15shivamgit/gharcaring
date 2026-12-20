/**
 * `pnpm env:check --target production|staging [--file path/to/values.env]` (P8-T10, guides/07 §2a):
 * checks the env vars of a deployed app — the current environment, or a dotenv file the owner keeps
 * outside the repo (e.g. copied from the password manager). Prints key names and reasons only, never
 * a value. Exit 1 when anything is an error.
 */
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { checkEnv, type EnvTarget } from "@/lib/ops/env-check";

const arg = (flag: string) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const target = arg("--target");
if (target !== "production" && target !== "staging") {
  console.error("Usage: pnpm env:check --target production|staging [--file values.env]");
  process.exit(2);
}
const file = arg("--file");
if (file && !existsSync(file)) {
  console.error(`No such file: ${file}`);
  process.exit(2);
}
const env = file ? (parseEnv(readFileSync(file, "utf8")) as Record<string, string>) : process.env;
const problems = checkEnv(env, target as EnvTarget);
for (const p of problems) console.log(`${p.level === "error" ? "✗ ERROR" : "! warn "}  ${p.key}: ${p.reason}`);
const errors = problems.filter((p) => p.level === "error").length;
console.log(errors ? `\n${errors} error(s), ${problems.length - errors} warning(s) — fix the errors before going live.` : `\nNo errors (${problems.length} warning(s)).`);
process.exit(errors ? 1 : 0);
