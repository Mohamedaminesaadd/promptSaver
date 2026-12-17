import { create } from "zustand";

/**
 * Whether the server ended this browser's session (401 `session_expired`). Set by the
 * query client when any request fails that way; the auth guard then sends the user to
 * the sign-in page. Nothing about the session itself is stored in the browser: the
 * session cookie is HttpOnly and the CSRF token lives in memory.
 */
interface SessionState {
  expired: boolean;
  markExpired: () => void;
  reset: () => void;
}

export const useSessionStore = create<SessionState>()((set) => ({
  expired: false,
  markExpired: () => {
    set({ expired: true });
  },
  reset: () => {
    set({ expired: false });
  },
}));
