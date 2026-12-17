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

// CodeMirror measures text through Range rectangles, which jsdom does not lay out.
const emptyRect = (): DOMRect => ({
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  toJSON: () => ({}),
});
const emptyRects = (): DOMRectList => {
  const list: DOMRect[] = [];
  return Object.assign(list, { item: () => null });
};
for (const target of [Range.prototype, Element.prototype]) {
  if (!("getClientRects" in target) || target === Range.prototype) {
    Object.defineProperty(target, "getClientRects", {
      configurable: true,
      writable: true,
      value: emptyRects,
    });
  }
}
if (!("getBoundingClientRect" in Range.prototype)) {
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    writable: true,
    value: emptyRect,
  });
}

export {};
