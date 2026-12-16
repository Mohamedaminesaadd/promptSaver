import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "@/app/App";
import { startThemeSync } from "@/stores/theme-store";

import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@/styles/globals.css";

const container = document.getElementById("root");
if (!container) {
  throw new Error("PromptOS: #root element not found in index.html");
}

// public/theme-init.js already set the theme before paint; from here the store owns it.
startThemeSync();

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
