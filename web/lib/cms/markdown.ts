/*
 * The small Markdown the CMS accepts (AC-T09, 09 §7.3), parsed into a tree that
 * components/cms/markdown.tsx turns into React elements, never into an HTML string. So raw
 * HTML in the text is just text.
 *
 * Blocks: headings (`#` → h2, `##` → h3, `###` and more → h4; the page title is the h1),
 * paragraphs (a single new line is a line break), `-`/`*`/`+` and `1.` lists (one level),
 * `>` quotes. Inline: **bold**, *italic* / _italic_, `code`, [text](link), `\` escapes.
 * Links may go to https, http, mailto, tel or a path on this site; any other link is shown as
 * its text only.
 */

export type Inline =
  | { t: "text"; v: string }
  | { t: "strong"; c: Inline[] }
  | { t: "em"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "link"; href: string; external: boolean; c: Inline[] }
  | { t: "br" };

export type Block =
  | { t: "h"; level: 2 | 3 | 4; c: Inline[] }
  | { t: "p"; c: Inline[] }
  | { t: "ul"; items: Inline[][] }
  | { t: "ol"; start: number; items: Inline[][] }
  | { t: "quote"; c: Block[] };

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s{0,3}[-*+]\s+(.*)$/;
const NUMBER = /^\s{0,3}(\d{1,9})[.)]\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const MAX_QUOTE_DEPTH = 3;

/** A safe link target, or null. Paths on this site stay as written; web links are normalised. */
export function safeHref(raw: string): { href: string; external: boolean } | null {
  const value = raw.trim();
  if (!value || /[\s\\]/.test(value)) return null;
  if (value.startsWith("#") || (value.startsWith("/") && !value.startsWith("//"))) return { href: value, external: false };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol === "https:" || url.protocol === "http:") return { href: url.href, external: true };
  if (url.protocol === "mailto:" || url.protocol === "tel:") return { href: value, external: false };
  return null;
}

export function parseMarkdown(source: string, depth = 0): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  const startsBlock = (line: string) => HEADING.test(line) || BULLET.test(line) || NUMBER.test(line) || (depth < MAX_QUOTE_DEPTH && QUOTE.test(line));

  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim() === "") {
      i += 1;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ t: "h", level: Math.min(heading[1]!.length + 1, 4) as 2 | 3 | 4, c: parseInline(heading[2]!) });
      i += 1;
      continue;
    }
    if (depth < MAX_QUOTE_DEPTH && QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]!)) {
        inner.push(QUOTE.exec(lines[i]!)![1]!);
        i += 1;
      }
      blocks.push({ t: "quote", c: parseMarkdown(inner.join("\n"), depth + 1) });
      continue;
    }
    const ordered = NUMBER.exec(line);
    if (ordered || BULLET.test(line)) {
      const pattern = ordered ? NUMBER : BULLET;
      const items: string[][] = [];
      while (i < lines.length) {
        const current = lines[i]!;
        const item = pattern.exec(current);
        if (item) items.push([item[ordered ? 2 : 1]!]);
        // An indented line continues the item above it.
        else if (/^\s{2,}\S/.test(current)) items[items.length - 1]!.push(current.trim());
        else break;
        i += 1;
      }
      const parsed = items.map((parts) => parseInline(parts.join("\n")));
      blocks.push(ordered ? { t: "ol", start: Number(ordered[1]), items: parsed } : { t: "ul", items: parsed });
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length && lines[i]!.trim() !== "" && (paragraph.length === 0 || !startsBlock(lines[i]!))) {
      paragraph.push(lines[i]!.trim());
      i += 1;
    }
    blocks.push({ t: "p", c: parseInline(paragraph.join("\n")) });
  }
  return blocks;
}

const ESCAPABLE = "\\`*_[]()#+-.!>";
const isWord = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);
const isSpace = (ch: string | undefined) => ch === undefined || /\s/.test(ch);

/** Where the closing `delim` for an opener at `from` is, or -1. */
function closing(text: string, delim: string, from: number): number {
  let at = text.indexOf(delim, from);
  while (at !== -1) {
    const before = text[at - 1];
    const after = text[at + delim.length];
    const escaped = before === "\\";
    // `_` must not touch a word on the outside (snake_case stays as it is).
    const fits = !isSpace(before) && !escaped && (delim[0] !== "_" || !isWord(after)) && (delim.length === 2 || text[at + 1] !== delim);
    if (fits && at > from) return at;
    at = text.indexOf(delim, at + 1);
  }
  return -1;
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer) out.push({ t: "text", v: buffer });
    buffer = "";
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    const next = text[i + 1];
    if (ch === "\\" && next !== undefined && ESCAPABLE.includes(next)) {
      buffer += next;
      i += 2;
      continue;
    }
    if (ch === "\n") {
      flush();
      out.push({ t: "br" });
      i += 1;
      continue;
    }
    if (ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        out.push({ t: "code", v: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (ch === "*" || ch === "_") {
      const delim = next === ch ? ch + ch : ch;
      const opens = !isSpace(text[i + delim.length]) && (ch !== "_" || !isWord(text[i - 1]));
      const end = opens ? closing(text, delim, i + delim.length) : -1;
      if (end !== -1) {
        flush();
        const inner = parseInline(text.slice(i + delim.length, end));
        out.push(delim.length === 2 ? { t: "strong", c: inner } : { t: "em", c: inner });
        i = end + delim.length;
        continue;
      }
      buffer += delim;
      i += delim.length;
      continue;
    }
    if (ch === "[") {
      const link = /^\[([^\]\n]+)\]\(([^)\s]*)\)/.exec(text.slice(i));
      if (link) {
        flush();
        // The label can't hold another link: it stops at the first `]`.
        const label = parseInline(link[1]!);
        const target = safeHref(link[2]!);
        if (target) out.push({ t: "link", ...target, c: label });
        else out.push(...label);
        i += link[0].length;
        continue;
      }
    }
    buffer += ch;
    i += 1;
  }
  flush();
  return out;
}

/** The text of some inline Markdown without its marks; a line break becomes a space. */
export function inlineText(nodes: Inline[]): string {
  return nodes.map((n) => (n.t === "text" || n.t === "code" ? n.v : n.t === "br" ? " " : inlineText(n.c))).join("");
}

/** The text of some Markdown, without its marks (FAQ answers in JSON-LD, AC-T12): blocks on their own lines. */
export function markdownText(source: string): string {
  const inline = inlineText;
  const block = (b: Block): string => (b.t === "ul" || b.t === "ol" ? b.items.map(inline).join("\n") : b.t === "quote" ? b.c.map(block).join("\n") : inline(b.c));
  return parseMarkdown(source).map(block).join("\n");
}
