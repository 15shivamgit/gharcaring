import type { ReactNode } from "react";
import { inlineText, parseMarkdown, type Block, type Inline } from "@/lib/cms/markdown";

/*
 * CMS Markdown as React elements (AC-T09). A Server Component: no client JS, and text is always
 * escaped by React, so `<script>` written in the CMS shows as text. Links leaving the site open
 * with `rel="noopener noreferrer nofollow"`.
 */

function inline(nodes: Inline[]): ReactNode[] {
  return nodes.map((node, i) => {
    switch (node.t) {
      case "text":
        return node.v;
      case "br":
        return <br key={i} />;
      case "strong":
        return <strong key={i}>{inline(node.c)}</strong>;
      case "em":
        return <em key={i}>{inline(node.c)}</em>;
      case "code":
        return (
          <code key={i} className="rounded-sm bg-navy-50 px-1 font-mono text-[0.9em]">
            {node.v}
          </code>
        );
      case "link":
        return (
          <a
            key={i}
            href={node.href}
            className="font-semibold text-navy-700 underline underline-offset-2"
            {...(node.external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}
          >
            {inline(node.c)}
          </a>
        );
    }
  });
}

function block(node: Block, i: number, id?: string): ReactNode {
  switch (node.t) {
    case "h": {
      const Tag = `h${node.level}` as const;
      const size = node.level === 2 ? "text-xl" : node.level === 3 ? "text-lg" : "text-base";
      // scroll-mt: an "On this page" jump lands below the sticky site header.
      return (
        <Tag key={i} id={id} className={`${size} font-bold text-ink${id ? " scroll-mt-24" : ""}`}>
          {inline(node.c)}
        </Tag>
      );
    }
    case "p":
      return <p key={i}>{inline(node.c)}</p>;
    case "ul":
      return (
        <ul key={i} className="list-disc space-y-1 ps-6">
          {node.items.map((item, j) => (
            <li key={j}>{inline(item)}</li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol key={i} start={node.start === 1 ? undefined : node.start} className="list-decimal space-y-1 ps-6">
          {node.items.map((item, j) => (
            <li key={j}>{inline(item)}</li>
          ))}
        </ol>
      );
    case "quote":
      return (
        <blockquote key={i} className="space-y-3 border-s-4 border-border ps-4 text-ink-muted">
          {node.c.map((child, j) => block(child, j))}
        </blockquote>
      );
  }
}

/**
 * Ids for the page's main headings: the top-level headings of the highest level the text uses
 * (`#` if any, else `##`, ...), numbered `{prefix}-1`, `{prefix}-2`, ... in order. Headings
 * inside quotes are left out.
 */
function outlineIds(blocks: Block[], prefix: string): (string | undefined)[] {
  const levels = blocks.flatMap((b) => (b.t === "h" ? [b.level] : []));
  if (!levels.length) return blocks.map(() => undefined);
  const top = Math.min(...levels);
  let n = 0;
  return blocks.map((b) => (b.t === "h" && b.level === top ? `${prefix}-${++n}` : undefined));
}

/** The main headings of `source` with the ids `<Markdown outlineId={prefix}>` gives them, for an "On this page" list. */
export function markdownOutline(source: string, prefix: string): { id: string; text: string }[] {
  const blocks = parseMarkdown(source);
  const ids = outlineIds(blocks, prefix);
  return blocks.flatMap((b, i) => (b.t === "h" && ids[i] ? [{ id: ids[i], text: inlineText(b.c) }] : []));
}

/** `outlineId` gives the main headings ids (see markdownOutline), so a page can link to them. */
export function Markdown({ source, className = "", outlineId }: { source: string; className?: string; outlineId?: string }) {
  const blocks = parseMarkdown(source);
  const ids = outlineId ? outlineIds(blocks, outlineId) : [];
  return <div className={`space-y-3 leading-relaxed ${className}`.trim()}>{blocks.map((b, i) => block(b, i, ids[i]))}</div>;
}
