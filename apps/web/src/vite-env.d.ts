/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional absolute API origin; defaults to the page origin (same-origin proxy). */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** apps/web/package.json version, injected at build time (vite.config.ts `define`). */
declare const __APP_VERSION__: string;
