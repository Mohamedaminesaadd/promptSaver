import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyTheme, readStoredPreference, resolveTheme, THEME_STORAGE_KEY } from "@/lib/theme";
import { mockMatchMedia } from "@/test/utils";

import themeInitSource from "../../public/theme-init.js?raw";

import { startThemeSync, useThemeStore } from "./theme-store";

const DARK = "(prefers-color-scheme: dark)";
const html = document.documentElement;

describe("theme primitives", () => {
  it("resolves the system preference against the OS theme", () => {
    expect(resolveTheme("system", "dark")).toBe("dark");
    expect(resolveTheme("system", "light")).toBe("light");
    expect(resolveTheme("light", "dark")).toBe("light");
    expect(resolveTheme("dark", "light")).toBe("dark");
  });

  it("falls back to system for missing or invalid stored values", () => {
    expect(readStoredPreference()).toBe("system");
    window.localStorage.setItem(THEME_STORAGE_KEY, "sepia");
    expect(readStoredPreference()).toBe("system");
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    expect(readStoredPreference()).toBe("dark");
  });

  it("applies the theme to <html>: class, color-scheme and data attribute", () => {
    applyTheme("dark");
    expect(html).toHaveClass("dark");
    expect(html.style.colorScheme).toBe("dark");
    expect(html.dataset.theme).toBe("dark");
    applyTheme("light");
    expect(html).not.toHaveClass("dark");
    expect(html.style.colorScheme).toBe("light");
  });

  it("suspends transitions for the frame in which the theme changes", () => {
    vi.useFakeTimers();
    applyTheme("dark");
    expect(html).toHaveClass("theme-switching");
    vi.runAllTimers();
    expect(html).not.toHaveClass("theme-switching");
  });
});

describe("pre-paint script (public/theme-init.js)", () => {
  const source = themeInitSource;
  // The file is our own classic script; running it as-is is the point of this test.
  const run = () => {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const script = new Function(source) as () => void;
    script();
  };

  it.each([
    ["dark", false, true],
    ["light", true, false],
    ["system", true, true],
    ["system", false, false],
    [null, true, true],
    ["bogus", false, false],
  ] as const)(
    "stored %s with OS dark=%s sets dark=%s before React loads",
    (stored, osDark, expectDark) => {
      mockMatchMedia({ [DARK]: osDark });
      if (stored !== null) window.localStorage.setItem(THEME_STORAGE_KEY, stored);
      run();
      expect(html.classList.contains("dark")).toBe(expectDark);
      expect(html.style.colorScheme).toBe(expectDark ? "dark" : "light");
    },
  );

  it("agrees with the store about the storage key", () => {
    expect(source).toContain(`"${THEME_STORAGE_KEY}"`);
  });
});

describe("theme store", () => {
  let stop: (() => void) | undefined;

  beforeEach(() => {
    stop = undefined;
  });
  afterEach(() => {
    stop?.();
  });

  it("switches theme and persists the preference", () => {
    stop = startThemeSync();
    act(() => {
      useThemeStore.getState().setPreference("dark");
    });
    expect(html).toHaveClass("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    act(() => {
      useThemeStore.getState().setPreference("light");
    });
    expect(html).not.toHaveClass("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("follows OS changes while the preference is system", () => {
    const media = mockMatchMedia({ [DARK]: false });
    useThemeStore.setState({ preference: "system", systemTheme: "light" });
    stop = startThemeSync();
    expect(html).not.toHaveClass("dark");

    act(() => {
      media.set(DARK, true);
    });
    expect(html).toHaveClass("dark");

    act(() => {
      media.set(DARK, false);
    });
    expect(html).not.toHaveClass("dark");
  });

  it("ignores OS changes when the user picked a theme", () => {
    const media = mockMatchMedia({ [DARK]: false });
    useThemeStore.setState({ preference: "light", systemTheme: "light" });
    stop = startThemeSync();
    act(() => {
      media.set(DARK, true);
    });
    expect(html).not.toHaveClass("dark");
  });

  it("picks up a change made in another tab", () => {
    stop = startThemeSync();
    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "dark" }),
      );
    });
    expect(useThemeStore.getState().preference).toBe("dark");
    expect(html).toHaveClass("dark");
  });

  it("stops listening after cleanup", () => {
    const media = mockMatchMedia({ [DARK]: false });
    useThemeStore.setState({ preference: "system", systemTheme: "light" });
    startThemeSync()();
    media.set(DARK, true);
    expect(html).not.toHaveClass("dark");
  });
});
