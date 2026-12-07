import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { PiiReveal } from "./pii-reveal";

// AC-T02 (09 §2): a masked number with a logged "Show".

const k = en.admin.kit;
const show = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: `${k.showNumber}: 98•••••210` })));

describe("PiiReveal", () => {
  it("shows the number from the server as a call link", async () => {
    const action = vi.fn(async () => ({ ok: true as const, value: "+919876543210" }));
    render(<PiiReveal masked="98•••••210" target="b1" action={action} labels={k} />);
    expect(screen.getByText("98•••••210")).toBeInTheDocument();
    await show();
    expect(action).toHaveBeenCalledWith("b1");
    expect(screen.getByRole("link", { name: "+919876543210" })).toHaveAttribute("href", "tel:+919876543210");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("refused or failed: the number stays masked with an error", async () => {
    const { unmount } = render(<PiiReveal masked="98•••••210" target="b1" action={async () => ({ ok: false, code: "NOT_FOUND" })} labels={k} />);
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent(k.showFailed);
    unmount();
    render(
      <PiiReveal
        masked="98•••••210"
        target="b1"
        action={async () => {
          throw new Error("offline");
        }}
        labels={k}
      />,
    );
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent(k.showFailed);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
