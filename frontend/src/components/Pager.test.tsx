import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Pager, StalePage, pagerSummary } from "./Pager";

describe("pagerSummary", () => {
  it("shows the range of a page without a total", () => {
    expect(pagerSummary({ offset: 20, count: 5 }, "campaigns")).toBe("21–25");
  });

  it("shows the range of a page with a total", () => {
    expect(pagerSummary({ offset: 0, count: 20, total: 45 }, "rows")).toBe(
      "1–20 of 45",
    );
  });

  it("names the offset of an empty page", () => {
    expect(pagerSummary({ offset: 40, count: 0 }, "campaigns")).toBe(
      "No campaigns at offset 40",
    );
    expect(pagerSummary({ offset: 40, count: 0, total: 3 }, "rows")).toBe(
      "No rows at offset 40 of 3",
    );
  });
});

describe("Pager", () => {
  const props = {
    shown: { offset: 20, count: 20 },
    noun: "campaigns" as const,
    offset: 20,
    isFetching: false,
    canNext: true,
    onPrevious: vi.fn(),
    onNext: vi.fn(),
  };

  it("calls the handlers", async () => {
    render(<Pager {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Previous" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(props.onPrevious).toHaveBeenCalledOnce();
    expect(props.onNext).toHaveBeenCalledOnce();
  });

  it("disables Previous on the first page and Next when there is none", () => {
    render(<Pager {...props} offset={0} canNext={false} />);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Previous" })
        .disabled,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled,
    ).toBe(true);
  });

  it("disables both buttons while fetching", () => {
    render(<Pager {...props} isFetching />);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Previous" })
        .disabled,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled,
    ).toBe(true);
  });

  it("leaves the summary empty without a page", () => {
    render(<Pager {...props} shown={undefined} />);
    expect(screen.getByRole("navigation").querySelector("p")?.textContent).toBe(
      "",
    );
  });
});

describe("StalePage", () => {
  it("marks a stale page busy", () => {
    render(
      <StalePage stale>
        <span>rows</span>
      </StalePage>,
    );
    expect(screen.getByText("rows").parentElement?.ariaBusy).toBe("true");
  });
});
