interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  /** The gateway origin in the code snippets. */
  readonly VITE_GATEWAY_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
