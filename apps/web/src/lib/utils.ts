import { createCn } from "cn/config";

/**
 * Class joining and Tailwind conflict resolution, taught the PromptOS theme scales.
 * Without them, custom utilities are misread: `text-label` (a font size) would be taken
 * for a text color and silently drop `text-primary`. Keep these lists in step with the
 * `@theme inline` block in styles/globals.css; src/styles/tokens.test.ts checks them.
 */
export const THEME_SCALES = {
  text: [
    "display",
    "h1",
    "h2",
    "h3",
    "h4",
    "body-lg",
    "body",
    "body-sm",
    "caption",
    "label",
    "code",
  ],
  shadow: ["raised", "floating", "overlay"],
  blur: ["floating", "overlay", "nav"],
  ease: ["standard", "emphasized", "exit"],
} as const;

export const cn = createCn({
  extend: {
    theme: {
      text: [...THEME_SCALES.text],
      shadow: [...THEME_SCALES.shadow],
      blur: [...THEME_SCALES.blur],
      ease: [...THEME_SCALES.ease],
    },
  },
});
