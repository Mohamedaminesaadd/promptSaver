import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { detectPlatform } from "@/lib/platform";
import { SHORTCUTS } from "@/lib/shortcuts";

import { KeyboardShortcut } from "./KeyboardShortcut";

function keycaps(container: HTMLElement) {
  return Array.from(container.querySelectorAll("kbd kbd")).map((key) => key.textContent);
}

describe("KeyboardShortcut", () => {
  it("prints macOS symbols and speaks the key names", () => {
    const { container } = render(
      <KeyboardShortcut shortcut={SHORTCUTS.commandPalette} platform="mac" />,
    );
    expect(keycaps(container)).toEqual(["⌘", "K"]);
    expect(container.querySelector(".sr-only")).toHaveTextContent("Command K");
    for (const key of container.querySelectorAll("kbd kbd")) {
      expect(key).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("prints Ctrl on Windows and Linux", () => {
    const { container } = render(
      <KeyboardShortcut shortcut={SHORTCUTS.commandPalette} platform="other" />,
    );
    expect(keycaps(container)).toEqual(["Ctrl", "K"]);
    expect(container.querySelector(".sr-only")).toHaveTextContent("Control K");
  });

  it("orders modifiers per platform convention", () => {
    const shortcut = { key: "p", mod: true, shift: true, alt: true };
    const mac = render(<KeyboardShortcut shortcut={shortcut} platform="mac" />);
    expect(keycaps(mac.container)).toEqual(["⌥", "⇧", "⌘", "P"]);
    const other = render(<KeyboardShortcut shortcut={shortcut} platform="other" />);
    expect(keycaps(other.container)).toEqual(["Ctrl", "Alt", "Shift", "P"]);
  });
});

describe("detectPlatform", () => {
  it.each([
    [{ userAgentData: { platform: "macOS" } }, "mac"],
    [{ platform: "MacIntel" }, "mac"],
    [{ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" }, "mac"],
    [{ userAgentData: { platform: "Windows" } }, "other"],
    [{ platform: "Linux x86_64", userAgent: "Mozilla/5.0 (X11; Linux x86_64)" }, "other"],
    [{ userAgent: "Mozilla/5.0 (Linux; Android 15)" }, "other"],
    [undefined, "other"],
  ] as const)("detects %o as %s", (nav, expected) => {
    expect(detectPlatform(nav)).toBe(expected);
  });
});
