/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional absolute API origin; defaults to the page origin (same-origin proxy). */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
