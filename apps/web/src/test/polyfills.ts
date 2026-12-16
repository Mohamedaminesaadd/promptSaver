/*
 * jsdom lacks a few browser APIs that Radix, cmdk and the shell use. These stand-ins
 * only make the APIs exist; tests that depend on their results control them directly
 * (see mockMatchMedia in ./utils).
 */

type MediaQueryListStub = Omit<MediaQueryList, "addListener" | "removeListener">;

// matchMedia: nothing matches unless a test says otherwise.
if (!("matchMedia" in window)) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => {
      const list: MediaQueryListStub = {
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      };
      return list as MediaQueryList;
    },
  });
}

if (!("ResizeObserver" in globalThis)) {
  Object.defineProperty(globalThis, "ResizeObserver", {
    configurable: true,
    writable: true,
    value: class {
      observe(): void {
        // jsdom does not lay out
      }
      unobserve(): void {
        // jsdom does not lay out
      }
      disconnect(): void {
        // jsdom does not lay out
      }
    },
  });
}

// ScrollRestoration scrolls the window on navigation.
window.scrollTo = () => undefined;

const elementStubs = {
  scrollIntoView: () => undefined,
  hasPointerCapture: () => false,
  setPointerCapture: () => undefined,
  releasePointerCapture: () => undefined,
};
for (const [name, value] of Object.entries(elementStubs)) {
  if (!(name in Element.prototype)) {
    Object.defineProperty(Element.prototype, name, { configurable: true, writable: true, value });
  }
}

export {};
