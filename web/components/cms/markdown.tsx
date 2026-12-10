import type { ReactNode } from "react";
import { parseMarkdown, type Block, type Inline } from "@/lib/cms/markdown";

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

function block(node: Block, i: number): ReactNode {
  switch (node.t) {
    case "h": {
      const Tag = `h${node.level}` as const;
      const size = node.level === 2 ? "text-xl" : node.level === 3 ? "text-lg" : "text-base";
      return (
        <Tag key={i} className={`${size} font-bold text-ink`}>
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
          {node.c.map(block)}
        </blockquote>
      );
  }
}

export function Markdown({ source, className = "" }: { source: string; className?: string }) {
  return <div className={`space-y-3 leading-relaxed ${className}`.trim()}>{parseMarkdown(source).map(block)}</div>;
}
