import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./button";

describe("Button", () => {
  it.each([
    ["primary", "bg-primary"],
    ["secondary", "bg-secondary"],
    ["outline", "border-input"],
    ["ghost", "hover:bg-accent"],
    ["destructive", "bg-destructive"],
    ["link", "text-primary"],
  ] as const)("renders the %s variant from tokens", (variant, tokenClass) => {
    render(<Button variant={variant}>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toHaveAttribute("data-variant", variant);
    expect(button).toHaveClass(tokenClass);
  });

  it("defaults to a primary, medium, non-submitting button", () => {
    render(<Button>Continue</Button>);
    const button = screen.getByRole("button", { name: "Continue" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveAttribute("data-variant", "primary");
    expect(button).toHaveAttribute("data-size", "md");
  });

  it.each(["sm", "md", "lg", "icon-sm", "icon", "icon-lg"] as const)("supports size %s", (size) => {
    render(
      <Button size={size} aria-label="Action">
        A
      </Button>,
    );
    expect(screen.getByRole("button", { name: "Action" })).toHaveAttribute("data-size", size);
  });

  it("shows a busy, disabled state while loading", async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Saving
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Saving" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button.querySelector("svg.animate-spin")).not.toBeNull();
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("does not fire when disabled and is skipped by Tab", async () => {
    const onClick = vi.fn();
    render(
      <>
        <Button disabled onClick={onClick}>
          Off
        </Button>
        <Button>On</Button>
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Off" }));
    expect(onClick).not.toHaveBeenCalled();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "On" })).toHaveFocus();
  });

  it("is reachable and operable with the keyboard", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Run</Button>);
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Run" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("names icon-only buttons through aria-label", () => {
    render(
      <Button size="icon" aria-label="Close">
        <svg aria-hidden="true" />
      </Button>,
    );
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("renders its child with button styling when asChild is set", () => {
    render(
      <Button asChild variant="outline">
        <a href="/system">Status</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Status" });
    expect(link).toHaveAttribute("data-variant", "outline");
    expect(link).toHaveClass("border-input");
  });
});
