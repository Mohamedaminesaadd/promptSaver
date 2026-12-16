import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Button } from "./button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "./sheet";

function Example({ side }: { side?: "left" | "right" | "bottom" | "top" }) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button>Open panel</Button>
      </SheetTrigger>
      <SheetContent side={side}>
        <SheetHeader>
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription>Narrow the list.</SheetDescription>
        </SheetHeader>
      </SheetContent>
    </Sheet>
  );
}

describe("Sheet", () => {
  it("opens as a labelled dialog from the requested side", async () => {
    render(<Example side="left" />);
    await userEvent.click(screen.getByRole("button", { name: "Open panel" }));

    const sheet = await screen.findByRole("dialog", { name: "Filters" });
    expect(sheet).toHaveAccessibleDescription("Narrow the list.");
    expect(sheet).toHaveAttribute("data-side", "left");
    expect(sheet).toContainElement(document.activeElement as HTMLElement);
  });

  it("defaults to the right side", async () => {
    render(<Example />);
    await userEvent.click(screen.getByRole("button", { name: "Open panel" }));
    expect(await screen.findByRole("dialog")).toHaveAttribute("data-side", "right");
  });

  it("respects the safe area when docked to the bottom", async () => {
    render(<Example side="bottom" />);
    await userEvent.click(screen.getByRole("button", { name: "Open panel" }));
    expect((await screen.findByRole("dialog")).className).toContain(
      "pb-[env(safe-area-inset-bottom)]",
    );
  });

  it("closes on Escape and restores focus", async () => {
    render(<Example />);
    const trigger = screen.getByRole("button", { name: "Open panel" });
    await userEvent.click(trigger);
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });
});
