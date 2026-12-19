import { afterEach, describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { useColorMode } from "./use-color-mode";

// guides/03 §2.1: the colour mode on screen, live.

function Probe() {
  return <p data-testid="mode">{useColorMode() ?? "unknown"}</p>;
}

afterEach(() => document.documentElement.classList.remove("dark"));

describe("useColorMode", () => {
  it("is unknown on the server", () => {
    expect(renderToString(<Probe />)).toContain("unknown");
  });

  it("reads the class and follows changes, then stops watching", async () => {
    const { unmount } = render(<Probe />);
    expect(screen.getByTestId("mode")).toHaveTextContent("light");
    await act(async () => document.documentElement.classList.add("dark"));
    expect(screen.getByTestId("mode")).toHaveTextContent("dark");
    unmount();
    document.documentElement.classList.remove("dark");
  });
});
