import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { ReviewSummary, starWord, tagLabel } from "./review-summary";

// P6-T07: one review shown — stars with a spoken label, the word, tags, comment.

describe("ReviewSummary", () => {
  it("stars, word, tags and comment", () => {
    render(<ReviewSummary rating={4} tags={["punctual", "clean_work"]} comment="Neat job" t={en.reviews} />);
    expect(screen.getByRole("img", { name: "4 of 5 stars · Good" })).toHaveAttribute("data-rating", "4");
    expect(screen.getByText("Good")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: en.reviews.tagsGood })).toHaveTextContent("PunctualClean work");
    expect(screen.getByText("Neat job")).toBeInTheDocument();
  });

  it("low stars: the 'what went wrong' list; no tags or comment: nothing extra", () => {
    const { rerender } = render(<ReviewSummary rating={2} tags={["late"]} comment={null} t={hi.reviews} />);
    expect(screen.getByRole("list", { name: hi.reviews.tagsBad })).toHaveTextContent(hi.reviews.tags.late);
    rerender(<ReviewSummary rating={5} tags={[]} comment={null} t={en.reviews} />);
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("unknown values fall back to themselves", () => {
    expect(starWord(en.reviews, 7)).toBe("7");
    expect(tagLabel(en.reviews, "sparkly")).toBe("sparkly");
  });
});
