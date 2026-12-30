import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Allow intentionally unused args/vars when prefixed with "_".
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "next/cache",
              importNames: ["updateTag", "revalidateTag"],
              message: "Use expireTags / expireTagsFromRoute (lib/cache/expire-tags.ts): a page rendered during the save would stay old.",
            },
          ],
        },
      ],
    },
  },
  { files: ["lib/cache/expire-tags.ts"], rules: { "no-restricted-imports": "off" } },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "public/sw.js",
    // MapLibre's worker, copied from node_modules (scripts/maplibre-worker.mjs).
    "public/maplibre/**",
    "coverage/**",
    "playwright-report/**",
  ]),
]);

export default eslintConfig;
