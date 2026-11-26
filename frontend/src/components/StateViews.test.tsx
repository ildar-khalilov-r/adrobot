import type { UseQueryResult } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EmptyState, ErrorMessage, Loading, QueryBoundary } from "./StateViews";

function queryOf(
  state: Partial<UseQueryResult<string[], Error>>,
): UseQueryResult<string[], Error> {
  return state as UseQueryResult<string[], Error>; // NOTE: tests build only the fields the boundary reads.
}

describe("state components", () => {
  it("Loading announces itself as a status", () => {
    render(<Loading />);
    expect(screen.getByRole("status").textContent).toBe("Loading…");
  });

  it("ErrorMessage shows the message as an alert", () => {
    render(<ErrorMessage error={new Error("boom")} />);
    expect(screen.getByRole("alert").textContent).toBe("boom");
  });

  it("EmptyState shows its message", () => {
    render(<EmptyState message="Nothing here" />);
    expect(screen.getByText("Nothing here")).toBeTruthy();
  });
});

describe("QueryBoundary", () => {
  const isEmpty = (rows: string[]) => rows.length === 0;
  const renderRows = (rows: string[]) => (
    <ul>
      {rows.map((row) => (
        <li key={row}>{row}</li>
      ))}
    </ul>
  );

  it("renders loading while pending", () => {
    render(
      <QueryBoundary query={queryOf({ isPending: true, isError: false })}>
        {renderRows}
      </QueryBoundary>,
    );
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("renders the error", () => {
    const query = queryOf({
      isPending: false,
      isError: true,
      error: new Error("nope"),
    });
    render(<QueryBoundary query={query}>{renderRows}</QueryBoundary>);
    expect(screen.getByRole("alert").textContent).toBe("nope");
  });

  it("renders the empty message for empty data", () => {
    const query = queryOf({ isPending: false, isError: false, data: [] });
    render(
      <QueryBoundary query={query} emptyMessage="none" isEmpty={isEmpty}>
        {renderRows}
      </QueryBoundary>,
    );
    expect(screen.getByText("none")).toBeTruthy();
  });

  it("renders children with the data", () => {
    const query = queryOf({
      isPending: false,
      isError: false,
      data: ["a", "b"],
    });
    render(
      <QueryBoundary query={query} emptyMessage="none" isEmpty={isEmpty}>
        {renderRows}
      </QueryBoundary>,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});
