import { describe, expect, it } from "vitest";

import { cn } from "./utils";

describe("cn", () => {
  it("treats custom type-scale utilities as font sizes, not colors", () => {
    expect(cn("text-label text-primary")).toBe("text-label text-primary");
    expect(cn("text-label text-primary", "text-body")).toBe("text-primary text-body");
    expect(cn("text-h1 text-foreground", "text-muted-foreground")).toBe(
      "text-h1 text-muted-foreground",
    );
  });

  it("resolves conflicts within the custom shadow, blur and easing scales", () => {
    expect(cn("shadow-raised", "shadow-floating")).toBe("shadow-floating");
    expect(cn("shadow-raised", "shadow-none")).toBe("shadow-none");
    expect(cn("backdrop-blur-overlay", "backdrop-blur-nav")).toBe("backdrop-blur-nav");
    expect(cn("ease-standard", "ease-exit")).toBe("ease-exit");
  });

  it("keeps conditional joining", () => {
    expect(cn("px-2", undefined, null, false, { "font-medium": true, "bg-accent": false })).toBe(
      "px-2 font-medium",
    );
  });
});
