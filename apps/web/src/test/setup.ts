import "@testing-library/jest-dom/vitest";
// Before the stores: they read matchMedia when their modules load.
import "./polyfills";

import { cleanup, configure } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import { useCommandRegistry } from "@/features/command-palette/registry";
import { setCsrfToken } from "@/services/api";
import { useLayoutStore } from "@/stores/layout-store";
import { useOverlayStore } from "@/stores/overlay-store";
import { useSessionStore } from "@/stores/session-store";
import { useThemeStore } from "@/stores/theme-store";
import { useWorkspaceStore } from "@/stores/workspace-store";

// The first render of a file loads route chunks and CodeMirror; under a parallel run that
// can take longer than the default 1 s that findBy* and waitFor wait.
configure({ asyncUtilTimeout: 4000 });

const initialStores = {
  theme: useThemeStore.getState(),
  layout: useLayoutStore.getState(),
  overlay: useOverlayStore.getState(),
  commands: useCommandRegistry.getState(),
  session: useSessionStore.getState(),
  workspace: useWorkspaceStore.getState(),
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
  useSessionStore.setState(initialStores.session, true);
  useWorkspaceStore.setState(initialStores.workspace, true);
  setCsrfToken(null);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
