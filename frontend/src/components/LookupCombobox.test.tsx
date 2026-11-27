import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { LookupCombobox } from "@/components/LookupCombobox";

const OPTIONS = [
  { id: 12, name: "12 Casino" },
  { id: 1, name: "1 Slots" },
  { id: 5, name: "5 Retired" },
];

function setup(props: Partial<Parameters<typeof LookupCombobox>[0]> = {}) {
  const onSelect = vi.fn();
  render(
    <LookupCombobox
      options={OPTIONS}
      value={null}
      onSelect={onSelect}
      aria-label="Offer"
      emptyMessage="No offers options in Keitaro"
      optionDisabled={(option) => option.id === 5}
      {...props}
    />,
  );
  return { onSelect, user: userEvent.setup() };
}

function optionNames() {
  return screen.queryAllByRole("option").map((item) => item.textContent);
}

describe("LookupCombobox", () => {
  it("lists the options and shows the selected label on the trigger", async () => {
    const { user } = setup({ value: 1 });
    const trigger = screen.getByRole("combobox", { name: "Offer" });
    expect(trigger.textContent).toContain("1 Slots");
    await user.click(trigger);
    expect(optionNames()).toEqual(["12 Casino", "1 Slots✓", "5 Retired"]);
  });

  it("ranks an exact id first", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText(/search/i), "1");
    expect(optionNames()).toEqual(["1 Slots", "12 Casino"]);
  });

  it("searches by name", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText(/search/i), "casino");
    expect(optionNames()).toEqual(["12 Casino"]);
  });

  it("shows the no-match state", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText(/search/i), "zzz");
    expect(screen.getByText("No match for “zzz”")).toBeTruthy();
  });

  it("selects by click and closes", async () => {
    const { user, onSelect } = setup();
    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "1 Slots" }));
    expect(onSelect).toHaveBeenCalledWith(1);
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("selects with the keyboard", async () => {
    const { user, onSelect } = setup();
    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText(/search/i), "slots{Enter}");
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it("Enter picks the exact-id match after typing its id", async () => {
    const { user, onSelect } = setup();
    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText(/search/i), "1{Enter}");
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it("Enter picks the first match after the query changes", async () => {
    const { user, onSelect } = setup();
    await user.click(screen.getByRole("combobox"));
    const input = screen.getByPlaceholderText(/search/i);
    await user.type(input, "casino");
    await user.clear(input);
    await user.type(input, "slots{Enter}");
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    const { user } = setup();
    const trigger = screen.getByRole("combobox");
    await user.click(trigger);
    await user.keyboard("{Escape}");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
  });

  it("cannot choose a disabled item by click or Enter", async () => {
    const { user, onSelect } = setup();
    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "5 Retired" }));
    await user.type(screen.getByPlaceholderText(/search/i), "retired{Enter}");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("disables the trigger and shows the empty message with no options", () => {
    setup({ options: [] });
    const trigger = screen.getByRole("combobox");
    expect((trigger as HTMLButtonElement).disabled).toBe(true);
    expect(trigger.textContent).toContain("No offers options in Keitaro");
  });

  it("disables the trigger when disabled", () => {
    setup({ disabled: true });
    expect((screen.getByRole("combobox") as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
