import { describe, expect, it } from "vitest";

import { THEME_SCALES } from "@/lib/utils";

import globalsCss from "./globals.css?raw";
import tokensCss from "./tokens.css?raw";

/*
 * Style consistency: every visual value lives in tokens.css, once; Tailwind reads it
 * through globals.css; components use token utilities only; text and focus indicators
 * meet WCAG 2.2 AA contrast in both themes.
 */

type Declarations = Map<string, string>;

/** Custom properties declared directly in the first block whose selector matches. */
function block(
  css: string,
  selector: RegExp,
): { declarations: Declarations; duplicates: string[] } {
  const match = selector.exec(css);
  if (!match) throw new Error(`Block ${String(selector)} not found`);
  let depth = 0;
  let index = match.index + match[0].length - 1;
  const start = index + 1;
  for (; index < css.length; index += 1) {
    if (css[index] === "{") depth += 1;
    if (css[index] === "}") {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  const body = css
    .slice(start, index)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    // Drop nested blocks (none expected, but keep the parser honest).
    .replace(/\{[^{}]*\}/g, "");
  const declarations: Declarations = new Map();
  const duplicates: string[] = [];
  for (const [, name = "", value = ""] of body.matchAll(/(--[\w-]+(?:\*)?)\s*:\s*([^;]+);/g)) {
    if (declarations.has(name)) duplicates.push(name);
    declarations.set(name, value.replace(/\s+/g, " ").trim());
  }
  return { declarations, duplicates };
}

const light = block(tokensCss, /:root\s*\{/);
const dark = block(tokensCss, /\.dark\s*\{/);
const themeInline = block(globalsCss, /@theme inline\s*\{/);

describe("tokens.css", () => {
  it("declares each token once per theme", () => {
    expect(light.duplicates).toEqual([]);
    expect(dark.duplicates).toEqual([]);
  });

  it("only overrides tokens in .dark that exist in :root", () => {
    const unknown = [...dark.declarations.keys()].filter((name) => !light.declarations.has(name));
    expect(unknown).toEqual([]);
  });

  it("gives every literal light color a dark value", () => {
    const literalColors = [...light.declarations]
      .filter(([, value]) => value.startsWith("oklch("))
      .map(([name]) => name);
    const missing = literalColors.filter((name) => !dark.declarations.has(name));
    expect(literalColors.length).toBeGreaterThan(40);
    expect(missing).toEqual([]);
  });

  it("is the only stylesheet with color literals", () => {
    const withoutTokens = globalsCss.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(withoutTokens).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch|oklab|lab|lch)a?\(/i);
  });
});

describe("Tailwind theme mapping (globals.css)", () => {
  it("maps tokens without declaring any value of its own", () => {
    const literal = [...themeInline.declarations].filter(
      ([, value]) => value !== "initial" && !/^var\(--[\w-]+\)$/.test(value),
    );
    expect(literal).toEqual([]);
  });

  it("points every mapping at a token that exists", () => {
    const missing = [...themeInline.declarations.values()]
      .map((value) => /^var\((--[\w-]+)\)$/.exec(value)?.[1])
      .filter((name): name is string => name !== undefined)
      .filter((name) => !light.declarations.has(name));
    expect(missing).toEqual([]);
  });

  it("resets Tailwind's default palette and scales", () => {
    for (const namespace of ["color", "font", "text", "radius", "shadow", "blur", "ease"]) {
      expect(themeInline.declarations.get(`--${namespace}-*`)).toBe("initial");
    }
  });

  it("keeps the class-merging scales in step with the theme", () => {
    const keys = (prefix: string) =>
      [...themeInline.declarations.keys()]
        .filter((name) => name.startsWith(`--${prefix}-`) && !name.endsWith("*"))
        .map((name) => name.slice(prefix.length + 3))
        .filter((name) => !name.includes("--"));
    expect(keys("text").sort()).toEqual([...THEME_SCALES.text].sort());
    expect(keys("shadow").sort()).toEqual([...THEME_SCALES.shadow].sort());
    expect(keys("blur").sort()).toEqual([...THEME_SCALES.blur].sort());
    expect(keys("ease").sort()).toEqual([...THEME_SCALES.ease].sort());
  });
});

describe("source files", () => {
  const sources = Object.entries(
    import.meta.glob<string>(["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}", "!/src/types/**"], {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  );

  const PALETTE =
    "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
  const forbidden: [string, RegExp][] = [
    ["color literal", /#[0-9a-f]{3,8}\b(?![-\w])|\b(?:rgb|hsl|oklch|oklab)a?\(/i],
    ["Tailwind palette color", new RegExp(`\\b[a-z-]+-(?:${PALETTE})-\\d{2,3}\\b`)],
    ["black/white utility", /\b(?:bg|text|border|ring|fill|stroke|outline)-(?:black|white)\b/],
    ["arbitrary color", /-\[(?:#|rgb|hsl|oklch|color:)/],
    ["default font size", /\btext-(?:xs|sm|base|lg|[2-9]?xl)\b/],
    ["default shadow", /\bshadow-(?:xs|sm|md|lg|xl|2xl)\b/],
    ["default blur", /\bblur-(?:xs|sm|md|lg|xl|2xl|3xl)\b/],
  ];

  it("found the source files", () => {
    expect(sources.length).toBeGreaterThan(50);
  });

  it.each(forbidden)("contain no %s", (_label, pattern) => {
    const offenders = sources
      .filter(([, source]) => pattern.test(source))
      .map(([file, source]) => `${file}: ${pattern.exec(source)?.[0] ?? ""}`);
    expect(offenders).toEqual([]);
  });
});

/* ---------- WCAG contrast, computed from the oklch tokens ---------- */

function resolve(name: string, theme: "light" | "dark", depth = 0): string {
  const value =
    (theme === "dark" ? dark.declarations.get(name) : undefined) ?? light.declarations.get(name);
  if (!value) throw new Error(`Unknown token ${name}`);
  const alias = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  if (alias && depth < 5) return resolve(alias, theme, depth + 1);
  return value;
}

/** Relative luminance (WCAG) of an `oklch(L C H)` color, clipped to sRGB. */
function luminance(oklch: string): number {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(oklch);
  if (!match) throw new Error(`Not an opaque oklch() color: ${oklch}`);
  const [L, C, H] = match.slice(1).map(Number) as [number, number, number];
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clip = (value: number) => Math.min(1, Math.max(0, value));
  const red = clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const green = clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const blue = clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(foreground: string, background: string, theme: "light" | "dark") {
  const [high, low] = [
    luminance(resolve(foreground, theme)),
    luminance(resolve(background, theme)),
  ].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

// [foreground, background, minimum ratio]. 4.5:1 for text (1.4.3), 3:1 for focus
// indicators and state colors (1.4.11).
const PAIRS: [string, string, number][] = [
  ...["--background", "--surface", "--surface-elevated", "--surface-muted"].map(
    (bg): [string, string, number] => ["--foreground", bg, 4.5],
  ),
  ...["--background", "--surface", "--surface-elevated", "--surface-muted", "--sidebar"].map(
    (bg): [string, string, number] => ["--muted-foreground", bg, 4.5],
  ),
  ["--card-foreground", "--card", 4.5],
  ["--popover-foreground", "--popover", 4.5],
  ["--secondary-foreground", "--secondary", 4.5],
  ["--accent-foreground", "--accent", 4.5],
  ["--muted-foreground", "--accent", 4.5],
  ["--sidebar-foreground", "--sidebar", 4.5],
  ["--sidebar-accent-foreground", "--sidebar-accent", 4.5],
  ["--primary-foreground", "--primary", 4.5],
  ["--primary-foreground", "--primary-hover", 4.5],
  ["--primary-foreground", "--primary-active", 4.5],
  ["--destructive-foreground", "--destructive-hover", 4.5],
  ["--destructive-foreground", "--destructive-active", 4.5],
  ["--primary", "--background", 4.5],
  ["--primary", "--surface", 4.5],
  ...["destructive", "success", "warning", "info", "ai"].flatMap(
    (status): [string, string, number][] => [
      [`--${status}-foreground`, `--${status}`, 4.5],
      [`--${status}-subtle-foreground`, `--${status}-subtle`, 4.5],
    ],
  ),
  ["--ring", "--background", 3],
  ["--ring", "--surface", 3],
  ["--ring", "--sidebar", 3],
  ["--primary", "--sidebar-accent", 3],
];

describe.each(["light", "dark"] as const)("contrast in the %s theme", (theme) => {
  it.each(PAIRS)("%s on %s is at least %d:1", (foreground, background, minimum) => {
    expect(contrast(foreground, background, theme)).toBeGreaterThanOrEqual(minimum);
  });
});
