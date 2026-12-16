// PromptOS pre-paint theme script.
//
// Loaded synchronously from <head> (an external file, because the CSP forbids inline
// scripts), so <html> has the right theme class before the first paint: no light flash
// for dark-theme users. Must match src/lib/theme.ts (storage key, values, `.dark` class);
// src/lib/theme.test.ts executes this file to check it.
(function () {
  var preference = "system";
  try {
    var stored = window.localStorage.getItem("promptos-theme");
    if (stored === "light" || stored === "dark" || stored === "system") preference = stored;
  } catch {
    // Storage unavailable: follow the system preference.
  }
  var dark =
    preference === "dark" ||
    (preference === "system" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  var root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  root.dataset.theme = dark ? "dark" : "light";
})();
