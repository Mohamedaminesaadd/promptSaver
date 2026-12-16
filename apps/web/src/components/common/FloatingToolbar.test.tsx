import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { FloatingToolbar, FloatingToolbarSeparator } from "./FloatingToolbar";

function Example() {
  return (
    <>
      <button type="button">Before</button>
      <FloatingToolbar aria-label="Formatting">
        <button type="button">Bold</button>
        <button type="button">Italic</button>
        <FloatingToolbarSeparator />
        <button type="button">Link</button>
      </FloatingToolbar>
      <button type="button">After</button>
    </>
  );
}

describe("FloatingToolbar", () => {
  it("is a labelled toolbar", () => {
    render(<Example />);
    expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeInTheDocument();
    expect(screen.getByRole("separator")).toHaveAttribute("aria-orientation", "vertical");
  });

  it("is a single tab stop", async () => {
    render(<Example />);
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Before" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Bold" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  });

  it("moves focus with the arrow keys, Home and End, wrapping around", async () => {
    render(<Example />);
    await userEvent.click(screen.getByRole("button", { name: "Bold" }));

    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("button", { name: "Italic" })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("button", { name: "Link" })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("button", { name: "Bold" })).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByRole("button", { name: "Link" })).toHaveFocus();
    await userEvent.keyboard("{Home}");
    expect(screen.getByRole("button", { name: "Bold" })).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(screen.getByRole("button", { name: "Link" })).toHaveFocus();
  });

  it("remembers the last focused button as the tab stop", async () => {
    render(<Example />);
    await userEvent.click(screen.getByRole("button", { name: "Bold" }));
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Italic" })).toHaveFocus();
  });
});
