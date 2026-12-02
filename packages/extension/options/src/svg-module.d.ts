// Vite gives the URL of an imported SVG (the logo from `@stash/ext-popup`).
declare module "*.svg" {
  const url: string;
  export default url;
}
