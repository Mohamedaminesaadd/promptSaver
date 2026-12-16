import { create } from "zustand";

/** App-wide overlays. Only one is open at a time: opening one replaces the other. */
export type GlobalOverlay = "command-palette" | "search" | "navigation";

interface OverlayState {
  active: GlobalOverlay | null;
  open: (overlay: GlobalOverlay) => void;
  /** Closes `overlay` if it is the open one (or whatever is open when omitted). */
  close: (overlay?: GlobalOverlay) => void;
  toggle: (overlay: GlobalOverlay) => void;
}

export const useOverlayStore = create<OverlayState>()((set) => ({
  active: null,
  open: (overlay) => {
    set({ active: overlay });
  },
  close: (overlay) => {
    set((state) => (overlay === undefined || state.active === overlay ? { active: null } : state));
  },
  toggle: (overlay) => {
    set((state) => ({ active: state.active === overlay ? null : overlay }));
  },
}));

/** `open`/`onOpenChange` props for a Radix dialog bound to one overlay. */
export function useOverlay(overlay: GlobalOverlay) {
  const isOpen = useOverlayStore((state) => state.active === overlay);
  const open = useOverlayStore((state) => state.open);
  const close = useOverlayStore((state) => state.close);
  return {
    open: isOpen,
    onOpenChange: (next: boolean) => {
      if (next) open(overlay);
      else close(overlay);
    },
  };
}
