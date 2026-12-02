// Vite gives the URL of an imported SVG (the logo on the pages from `@stash/ext-popup` and
// `@stash/ext-options`, which the entry points mount).
declare module "*.svg" {
  const url: string;
  export default url;
}

// What `wxt.config.ts` bakes into the bundle (`@stash/ext-build/build-origin`).
interface ImportMetaEnv {
  readonly STASH_WEB_ORIGIN?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
