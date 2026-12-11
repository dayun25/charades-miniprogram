/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CLOUD_PROVIDER?: string;
  readonly VITE_UNICLOUD_ENDPOINT?: string;
  readonly VITE_UNICLOUD_TOKEN?: string;
  readonly VITE_CLOUD_POLL_INTERVAL_SEC?: string;
  readonly VITE_WXCLOUD_ENV_ID?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_MEMFIRE_URL?: string;
  readonly VITE_MEMFIRE_ANON_KEY?: string;
  readonly VITE_RELEASE_MODE?: 'full' | 'charades-only';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default component;
}
