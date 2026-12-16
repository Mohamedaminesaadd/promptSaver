/** "mac" covers macOS and iOS/iPadOS (⌘ key); everything else uses Ctrl. */
export type Platform = "mac" | "other";

interface NavigatorWithUAData {
  platform?: string;
  userAgent?: string;
  userAgentData?: { platform?: string };
}

export function detectPlatform(nav: NavigatorWithUAData | undefined): Platform {
  if (!nav) return "other";
  const platform = nav.userAgentData?.platform ?? nav.platform ?? "";
  const userAgent = nav.userAgent ?? "";
  const isApple =
    /mac|iphone|ipad|ipod/i.test(platform) || /Mac OS X|iPhone|iPad|iPod/.test(userAgent);
  return isApple ? "mac" : "other";
}

let cachedPlatform: Platform | undefined;

/** The current platform, detected once per session. */
export function getPlatform(): Platform {
  cachedPlatform ??= detectPlatform(typeof navigator === "undefined" ? undefined : navigator);
  return cachedPlatform;
}
