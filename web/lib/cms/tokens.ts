/*
 * Live tokens and the placeholder guard (AC-T24, 09 §7.8): `{{name}}` and `{{#if name}}…{{/if}}`
 * in CMS text, filled with today's settings and catalog values. The parser gives typed nodes and
 * the result is Markdown source for the §7.3 renderer, so a value never becomes HTML. Pure: the
 * editor's preview runs it in the browser with the values the server sent.
 */

/** Today's values in one language: `tokens` (null = not set yet), `conditions`, and each token's label for `[OWNER: …]`. */
export type TokenValues = {
  tokens: Record<string, string | null>;
  conditions: Record<string, boolean>;
  labels: Record<string, string>;
};

export type TokenInfo = { name: string; en: string; hi: string };

/** The tokens every page can use (09 §7.8); `fee.*` and `rate.*` come from the catalog. */
export const STATIC_TOKENS: readonly TokenInfo[] = [
  { name: "support_phone", en: "Support phone", hi: "सपोर्ट फ़ोन" },
  { name: "support_whatsapp", en: "Support WhatsApp", hi: "सपोर्ट WhatsApp" },
  { name: "support_email", en: "Support email", hi: "सपोर्ट ईमेल" },
  { name: "support_hours", en: "Support hours", hi: "सपोर्ट का समय" },
  { name: "warranty_days", en: "Warranty (days)", hi: "वारंटी (दिन)" },
  { name: "late_cancel_fee", en: "Late-cancel fee", hi: "देर से कैंसल करने की फ़ीस" },
  { name: "inspection_fee_from", en: "Lowest inspection fee", hi: "सबसे कम जाँच फ़ीस" },
  { name: "cities_served", en: "Cities served", hi: "सेवा वाले शहर" },
  { name: "business.name", en: "Business name", hi: "बिज़नेस का नाम" },
  { name: "business.address", en: "Business address", hi: "बिज़नेस का पता" },
  { name: "business.gstin", en: "GSTIN", hi: "GSTIN" },
  { name: "grievance.name", en: "Grievance officer name", hi: "शिकायत अधिकारी का नाम" },
  { name: "grievance.email", en: "Grievance officer email", hi: "शिकायत अधिकारी का ईमेल" },
  { name: "grievance.phone", en: "Grievance officer phone", hi: "शिकायत अधिकारी का फ़ोन" },
];

/** Conditions for `{{#if …}}` besides the tokens themselves (a token is true when it has a value). */
export const CONDITIONS: readonly TokenInfo[] = [
  { name: "payment.online_enabled", en: "Online payment is on", hi: "ऑनलाइन पेमेंट चालू है" },
  { name: "late_cancel_fee.next_booking", en: "Late-cancel fee goes on the next booking", hi: "देर से कैंसल की फ़ीस अगली बुकिंग में जुड़ती है" },
];

type CatalogService = { slug: string; name: { en: string; hi: string }; rateCard: { key: string; en: string; hi: string }[] };

/** Every token: the static ones, then `fee.<service>` and `rate.<service>.<item>` for each service. */
export function tokenCatalogue(services: readonly CatalogService[]): TokenInfo[] {
  const list = [...STATIC_TOKENS];
  for (const s of services) {
    list.push({ name: `fee.${s.slug}`, en: `${s.name.en}: inspection fee`, hi: `${s.name.hi}: जाँच फ़ीस` });
    for (const item of s.rateCard) list.push({ name: `rate.${s.slug}.${item.key}`, en: `${s.name.en}: ${item.en}`, hi: `${s.name.hi}: ${item.hi}` });
  }
  return list;
}

export type TemplateNode = { kind: "text"; text: string } | { kind: "token"; name: string } | { kind: "if"; name: string; children: TemplateNode[] };
/** `unclosed` / `stray`: a `{{#if}}` without `{{/if}}` or the other way round; `unknown:<name>`: not a token or condition. */
export type TemplateError = "unclosed" | "stray" | `unknown:${string}`;

const TAG = /\{\{\s*(?:#if\s+([a-z0-9_.-]+)|(\/if)|([a-z0-9_.-]+))\s*\}\}/gi;
const OTHER_BRACES = /\{\{[^{}]*\}\}/g;

/** The text as nodes. A `{{#if}}` left open keeps its content (shown always); a stray `{{/if}}` is dropped. */
export function parseTemplate(source: string): { nodes: TemplateNode[]; errors: TemplateError[] } {
  const root: TemplateNode[] = [];
  const stack: TemplateNode[][] = [root];
  const errors: TemplateError[] = [];
  const text = (value: string) => {
    if (!value) return;
    for (const raw of value.match(OTHER_BRACES) ?? []) errors.push(`unknown:${raw.slice(2, -2).trim()}`);
    stack.at(-1)!.push({ kind: "text", text: value });
  };
  let last = 0;
  for (const m of source.matchAll(TAG)) {
    text(source.slice(last, m.index));
    last = m.index + m[0].length;
    const [, ifName, close, name] = m;
    if (ifName) {
      const node: TemplateNode = { kind: "if", name: ifName.toLowerCase(), children: [] };
      stack.at(-1)!.push(node);
      stack.push(node.children);
    } else if (close) {
      if (stack.length > 1) stack.pop();
      else errors.push("stray");
    } else {
      stack.at(-1)!.push({ kind: "token", name: name!.toLowerCase() });
    }
  }
  text(source.slice(last));
  if (stack.length > 1) errors.push("unclosed");
  return { nodes: root, errors };
}

const MARKDOWN_SPECIAL = /[\\`*_[\]]/g;
const escapeMarkdown = (value: string) => value.replace(MARKDOWN_SPECIAL, "\\$&");

/**
 * The text with tokens filled in (Markdown source). `check`: a missing value becomes
 * `[OWNER: <label>]` (the guard counts it); `public`: nothing. Unknown names stay as written.
 */
export function renderTemplate(source: string, values: TokenValues, mode: "public" | "check" = "public"): string {
  const render = (nodes: TemplateNode[]): string =>
    nodes
      .map((node) => {
        if (node.kind === "text") return node.text;
        if (node.kind === "if") return conditionOf(node.name, values) ? render(node.children) : "";
        if (!(node.name in values.tokens)) return `{{${node.name}}}`;
        const value = values.tokens[node.name];
        if (value) return escapeMarkdown(value);
        return mode === "check" ? `[OWNER: ${values.labels[node.name] ?? node.name}]` : "";
      })
      .join("");
  return render(parseTemplate(source).nodes);
}

function conditionOf(name: string, values: TokenValues): boolean {
  if (name in values.conditions) return values.conditions[name]!;
  return Boolean(values.tokens[name]);
}

/** Lint errors (block publishing): broken `{{#if}}` and names that are neither tokens nor conditions. */
export function templateErrors(source: string, values: TokenValues): TemplateError[] {
  const { nodes, errors } = parseTemplate(source);
  const found = new Set<TemplateError>(errors);
  const walk = (list: TemplateNode[]) => {
    for (const node of list) {
      if (node.kind === "token" && !(node.name in values.tokens)) found.add(`unknown:${node.name}`);
      if (node.kind === "if") {
        if (!(node.name in values.conditions) && !(node.name in values.tokens)) found.add(`unknown:${node.name}`);
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return [...found];
}

const PLACEHOLDER = /\[OWNER:[^\]\n]*\]/g;

/** The `[OWNER: …]` placeholders in a text (after tokens are filled in with `check`). */
export function placeholders(text: string): string[] {
  return text.match(PLACEHOLDER) ?? [];
}

/** A line longer than this gets a lint warning (doesn't block). */
export const LONG_LINE = 600;

/** How many lines are longer than LONG_LINE. */
export function longLines(text: string): number {
  return text.split("\n").filter((line) => line.length > LONG_LINE).length;
}

/** One text's guard result: placeholders after filling in, and lint errors. */
export function checkTemplate(source: string, values: TokenValues): { placeholders: string[]; errors: TemplateError[] } {
  return { placeholders: placeholders(renderTemplate(source, values, "check")), errors: templateErrors(source, values) };
}
