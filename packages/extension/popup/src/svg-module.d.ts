// Vite gives the URL of an imported SVG (the logo on the popup and the options page).
declare module "*.svg" {
  const url: string;
  export default url;
}
