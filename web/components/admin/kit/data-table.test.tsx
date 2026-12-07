import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { DataTable, Pagination, type Column } from "./data-table";

// AC-T02 (09 §5, ADR-033): the server-rendered table — sortable headers, row links, pagination.

type Row = { id: string; code: string; amount: number };
const rows: Row[] = [
  { id: "a", code: "GC1", amount: 100 },
  { id: "b", code: "GC2", amount: 200 },
];
const columns: Column<Row>[] = [
  { key: "code", header: "Booking", cell: (r) => r.code, sort: "newest", locked: true },
  { key: "note", header: "Note", cell: () => <button type="button">Show</button> },
  { key: "amount", header: "Amount", cell: (r) => `₹${r.amount}`, sort: "amount", align: "right", className: "font-bold" },
];
const sortHref = (key: string, dir: string) => `/b?sort=${key}&dir=${dir}`;

describe("DataTable", () => {
  it("sortable headers are links that flip the active column; aria-sort says the state", () => {
    render(<DataTable id="t" label="Bookings" columns={columns} rows={rows} rowKey={(r) => r.id} sort={{ key: "amount", dir: "desc" }} sortHref={sortHref} labels={en.admin.kit} testId="table" />);
    const headers = screen.getAllByRole("columnheader");
    expect(headers.map((h) => h.getAttribute("aria-sort"))).toEqual(["none", null, "descending"]);
    expect(within(headers[0]!).getByRole("link")).toHaveAttribute("href", "/b?sort=newest&dir=desc");
    expect(within(headers[2]!).getByRole("link")).toHaveAttribute("href", "/b?sort=amount&dir=asc");
    expect(headers[2]).toHaveTextContent(`(${en.admin.kit.sortedDesc})`);
    expect(within(headers[1]!).queryByRole("link")).toBeNull();
    expect(screen.getByRole("table", { name: "Bookings" })).toHaveAttribute("data-testid", "table");
    expect(screen.getByTestId("table").parentElement).toHaveAttribute("data-table", "t");
  });

  it("ascending: the link goes back to descending", () => {
    render(<DataTable id="t" label="L" columns={columns} rows={rows} rowKey={(r) => r.id} sort={{ key: "amount", dir: "asc" }} sortHref={sortHref} labels={en.admin.kit} />);
    const amount = screen.getAllByRole("columnheader")[2]!;
    expect(amount).toHaveAttribute("aria-sort", "ascending");
    expect(within(amount).getByRole("link")).toHaveAttribute("href", "/b?sort=amount&dir=desc");
    expect(amount).toHaveTextContent(`(${en.admin.kit.sortedAsc})`);
  });

  it("with rowHref the link column becomes a stretched row link; cells carry data-col", () => {
    render(<DataTable id="t" label="L" columns={columns} rows={rows} rowKey={(r) => r.id} rowHref={(r) => `/b/${r.id}`} labels={en.admin.kit} />);
    const link = screen.getByRole("link", { name: "GC2" });
    expect(link).toHaveAttribute("href", "/b/b");
    expect(link.closest("tr")).toHaveClass("relative");
    expect(screen.getByText("₹200").closest("td")).toHaveAttribute("data-col", "amount");
    // Without sortHref, sortable headers are plain text.
    expect(within(screen.getAllByRole("columnheader")[0]!).queryByRole("link")).toBeNull();
  });

  it("linkColumn picks another column; without rowHref there are no row links", () => {
    const { unmount } = render(<DataTable id="t" label="L" columns={columns} rows={rows} rowKey={(r) => r.id} rowHref={(r) => `/b/${r.id}`} linkColumn="amount" labels={en.admin.kit} />);
    expect(screen.getByRole("link", { name: "₹100" })).toHaveAttribute("href", "/b/a");
    unmount();
    render(<DataTable id="t" label="L" columns={columns} rows={rows} rowKey={(r) => r.id} labels={en.admin.kit} />);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByText("GC1").closest("tr")).not.toHaveClass("relative");
  });

  it("no columns: an empty table", () => {
    render(<DataTable id="t" label="L" columns={[]} rows={[]} rowKey={() => "x"} rowHref={() => "/"} labels={en.admin.kit} />);
    expect(screen.queryAllByRole("columnheader")).toHaveLength(0);
  });
});

describe("Pagination", () => {
  const labels = en.admin.bk;
  const href = (n: number) => `/b?page=${n}`;

  it("nothing without rows", () => {
    const { container } = render(<Pagination page={1} pageSize={25} total={0} href={href} label="Bookings" labels={labels} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("first page: count and Next only; middle: both; last: Previous only", () => {
    const { rerender } = render(<Pagination page={1} pageSize={25} total={60} href={href} label="Bookings" labels={labels} testId="count" />);
    expect(screen.getByTestId("count")).toHaveTextContent("1–25 of 60");
    expect(screen.getByRole("link", { name: /Next/ })).toHaveAttribute("href", "/b?page=2");
    expect(screen.queryByRole("link", { name: /Previous/ })).toBeNull();
    rerender(<Pagination page={2} pageSize={25} total={60} href={href} label="Bookings" labels={labels} testId="count" />);
    expect(screen.getByRole("link", { name: /Previous/ })).toHaveAttribute("href", "/b?page=1");
    expect(screen.getByRole("link", { name: /Next/ })).toBeInTheDocument();
    rerender(<Pagination page={3} pageSize={25} total={60} href={href} label="Bookings" labels={labels} testId="count" />);
    expect(screen.getByTestId("count")).toHaveTextContent("51–60 of 60");
    expect(screen.queryByRole("link", { name: /Next/ })).toBeNull();
    // A page past the end still reads sensibly.
    rerender(<Pagination page={9} pageSize={25} total={60} href={href} label="Bookings" labels={labels} testId="count" />);
    expect(screen.getByTestId("count")).toHaveTextContent("60–60 of 60");
  });
});
