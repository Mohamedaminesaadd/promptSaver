import "@testing-library/jest-dom/vitest";
// Before the stores: they read matchMedia when their modules load.
import "./polyfills";

import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import { useCommandRegistry } from "@/features/command-palette/registry";
import { useLayoutStore } from "@/stores/layout-store";
import { useOverlayStore } from "@/stores/overlay-store";
import { useThemeStore } from "@/stores/theme-store";

const initialStores = {
  theme: useThemeStore.getState(),
  layout: useLayoutStore.getState(),
  overlay: useOverlayStore.getState(),
  commands: useCommandRegistry.getState(),
};

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.className = "";
  document.documentElement.removeAttribute("style");
  delete document.documentElement.dataset.theme;
  useThemeStore.setState(initialStores.theme, true);
  useLayoutStore.setState(initialStores.layout, true);
  useOverlayStore.setState(initialStores.overlay, true);
  useCommandRegistry.setState(initialStores.commands, true);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
