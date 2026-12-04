import { defineConfig } from "vite";

// The landing is one HTML page and its stylesheet: the build ships no JavaScript. Fonts are
// bundled from @fontsource (imported by `src/landing.css`), so the page loads nothing from
// another origin.
export default defineConfig({
  server: { port: 5174 },
  preview: { port: 4174 },
  build: {
    // Small files (the favicon) stay files instead of data: URLs inside the CSS.
    assetsInlineLimit: 0,
  },
});
