import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";
import * as StashMark from "./stash-mark.ts";

// The server-rendered consent page; signing in happens in the web app. Minimal "Stash tactile"
// (docs/design.md): dark or light from `prefers-color-scheme`, labels and data only.

export const escape = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const styles = `:root{color-scheme:dark light;--bg:#f7f7f8;--fg:#111113;--muted:#6b6b70;--line:#e4e4e7}
@media (prefers-color-scheme:dark){:root{--bg:#0c0c0d;--fg:#ededed;--muted:#8f8f8f;--line:#1f1f21}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 Geist,ui-sans-serif,system-ui,sans-serif}
main{max-width:420px;margin:12vh auto;padding:0 16px}
.mark{display:flex;align-items:center;gap:10px;font-size:21px;line-height:1;font-weight:600;letter-spacing:-.05em;margin:0 0 24px}
.mark svg{display:block;flex:none}
.glow{mix-blend-mode:screen}
h1{font-size:14px;font-weight:500;margin:0 0 8px}
p{margin:0 0 16px}
.muted{color:var(--muted)}
.mono{font-family:"Geist Mono",ui-monospace,monospace;font-size:12px}
.actions{display:flex;gap:8px;flex-wrap:wrap}
.button{display:inline-flex;align-items:center;min-height:34px;padding:0 14px;border-radius:8px;font:500 13px inherit;font-family:inherit;text-decoration:none;cursor:pointer;background:linear-gradient(180deg,#fff 0%,#f3f3f4 100%);border:1px solid #d4d4d8;box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 1px 1px rgba(0,0,0,.08),0 2px 4px rgba(0,0,0,.06);color:#111113}
.button:active{transform:translateY(.5px)}
.primary{background:linear-gradient(180deg,#2a2a2d 0%,#161618 100%);border-color:#0b0b0c;box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 1px 1px rgba(0,0,0,.1),0 2px 6px rgba(0,0,0,.1);color:#fff}
@media (prefers-color-scheme:dark){
.button{background:linear-gradient(180deg,#262629 0%,#1d1d1f 100%);border-color:#080809;box-shadow:inset 0 1px 0 rgba(255,255,255,.07),inset 0 -1px 0 rgba(0,0,0,.3),0 1px 1px rgba(0,0,0,.5),0 2px 4px rgba(0,0,0,.2);color:#ededed}
.primary{background:linear-gradient(180deg,#f6f6f6 0%,#dbdbdb 100%);border-color:#808080;box-shadow:inset 0 1px 0 rgba(255,255,255,.9),inset 0 -1px 0 #c2c2c2,0 1px 1px rgba(0,0,0,.55),0 2px 6px rgba(0,0,0,.25);color:#111}}
.button:focus-visible,a:focus-visible{outline:2px solid color-mix(in srgb,var(--fg) 40%,transparent);outline-offset:2px}
a{color:inherit;text-decoration-color:var(--line);text-underline-offset:4px}
a:hover{text-decoration-color:currentColor}`;

const page = (title: string, body: string) =>
  `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${escape(title)}</title>
<style>${styles}</style>
<main>
<p class="mark">${StashMark.svg}<span>stash</span></p>
${body}
</main>
</html>`;

export const consent = (details: ConsentDescription, handle: string) => {
  const name = escape(details.clientName);
  const origin = details.clientDomain
    ? `Published by <strong>${escape(details.clientDomain)}</strong>.`
    : "Unverified app name.";
  const loopback = details.redirectIsLoopback
    ? "<p><strong>Access goes to an app on this computer.</strong> Continue only if you just started signing in from it.</p>"
    : "";
  return page(
    `Authorize ${details.clientName}`,
    `<h1>Allow ${name} to use your Stash?</h1>
<p class="muted">${origin} Access goes to <span class="mono">${escape(details.redirectHost)}</span>.</p>
${loopback}
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">
  <p class="muted">Next, sign in with a passkey or Google.</p>
  <p class="actions">
    <button class="button primary" name="decision" value="approve">Continue</button>
    <button class="button" name="decision" value="deny">Deny</button>
  </p>
</form>`,
  );
};
