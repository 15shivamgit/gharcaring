import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Markdown } from "./markdown";

// AC-T09 (09 §7.3): CMS Markdown rendered as React elements, never as HTML.

describe("Markdown", () => {
  it("headings, paragraphs, lists, quotes, inline styles and links", () => {
    const source = [
      "# Our promise",
      "## Warranty",
      "### Small print",
      "We fix it **right** and *fast*.",
      "Call `1800` today.",
      "",
      "- One",
      "- Two",
      "",
      "2. Second",
      "3. Third",
      "",
      "1. First",
      "",
      "> Quoted",
      "",
      "Read [the terms](/en/terms) or [our blog](https://blog.example.com).",
    ].join("\n");
    const { container } = render(<Markdown source={source} className="text-sm" />);
    expect(screen.getByRole("heading", { level: 2, name: "Our promise" })).toHaveClass("text-xl");
    expect(screen.getByRole("heading", { level: 3, name: "Warranty" })).toHaveClass("text-lg");
    expect(screen.getByRole("heading", { level: 4, name: "Small print" })).toHaveClass("text-base");
    expect(container.querySelector("strong")).toHaveTextContent("right");
    expect(container.querySelector("em")).toHaveTextContent("fast");
    expect(container.querySelector("code")).toHaveTextContent("1800");
    expect(container.querySelector("br")).not.toBeNull();
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    const lists = container.querySelectorAll("ol");
    expect(lists[0]).toHaveAttribute("start", "2");
    expect(lists[1]).not.toHaveAttribute("start");
    expect(container.querySelector("blockquote")).toHaveTextContent("Quoted");
    const terms = screen.getByRole("link", { name: "the terms" });
    expect(terms).toHaveAttribute("href", "/en/terms");
    expect(terms).not.toHaveAttribute("target");
    const blog = screen.getByRole("link", { name: "our blog" });
    expect(blog).toHaveAttribute("href", "https://blog.example.com/");
    expect(blog).toHaveAttribute("target", "_blank");
    expect(blog).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(container.firstElementChild).toHaveClass("text-sm");
  });

  it("raw HTML and unsafe links are only text", () => {
    const { container } = render(<Markdown source={'<img src=x onerror="alert(1)"> [x](javascript:alert(1))'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container).toHaveTextContent('<img src=x onerror="alert(1)"> x)');
    expect(container.firstElementChild?.className).toBe("space-y-3 leading-relaxed");
  });
});
