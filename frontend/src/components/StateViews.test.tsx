import type { UseQueryResult } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/client";
import { LanguageContext } from "@/i18n/language";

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

  it.each([
    ["geo_stream", "Этап «Создание геопотока»:"],
    ["offer_stream", "Этап «Создание потока офферов»:"],
  ] as const)(
    "ErrorMessage translates the %s step in Russian",
    (step, label) => {
      render(
        <LanguageContext value="ru">
          <ErrorMessage
            error={new ApiError(502, "boom", { step, hasBody: true })}
          />
        </LanguageContext>,
      );
      expect(screen.getByRole("alert").textContent).toContain(label);
    },
  );

  it("ErrorMessage shows the backend message alone in English", () => {
    render(
      <ErrorMessage
        error={
          new ApiError(502, "Creating the geo stream failed: boom", {
            step: "geo_stream",
            hasBody: true,
          })
        }
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe(
      "Creating the geo stream failed: boom",
    );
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
    expect(within(screen.getByRole("alert")).getByText("nope")).toBeTruthy();
  });

  it("offers Retry on the error, which refetches the query", async () => {
    const refetch = vi.fn();
    const query = queryOf({
      isPending: false,
      isError: true,
      error: new Error("nope"),
      refetch,
    });
    render(<QueryBoundary query={query}>{renderRows}</QueryBoundary>);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledOnce();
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
