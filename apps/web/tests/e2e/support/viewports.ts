/** The four widths every screen is checked at (spec §7 breakpoints). */
export interface Viewport {
  width: number;
  height: number;
  /** Phone and tablet: touch input, mobile viewport handling. */
  touch: boolean;
  /** Which navigation the shell must show at this width. */
  navigation: "bottom-nav" | "rail" | "sidebar";
}

export const VIEWPORTS: readonly Viewport[] = [
  { width: 390, height: 844, touch: true, navigation: "bottom-nav" },
  { width: 768, height: 1024, touch: true, navigation: "rail" },
  { width: 1280, height: 800, touch: false, navigation: "sidebar" },
  { width: 1600, height: 900, touch: false, navigation: "sidebar" },
];
