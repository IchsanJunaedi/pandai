/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE?: string
  readonly VITE_DEMO_ADMIN_PASSWORD?: string
  readonly VITE_DEMO_SUPIR_PASSWORD?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
