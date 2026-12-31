/**
 * The DevTools panel's stylesheet, served as a file so pages with a strict `style-src` still show it, and linked
 * inside the panel's shadow root so the page's styles and the panel's never meet. The colors are the docs site's
 * (decision 0085): zinc for text, the cobalt accent for actions and teal for "live"; every pair passes WCAG AA.
 */

/** The stylesheet text. */
export const PANEL_STYLE = `
:host { all: initial; }
* { box-sizing: border-box; }
.root {
  --bg: #ffffff; --fg: #18181b; --muted: #52525b; --line: #d4d4d8; --soft: #f4f4f5;
  --accent: #3346d3; --accent-fg: #ffffff; --live: #0f766e; --bad: #b91c1c; --focus: #3346d3;
  font: 14px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  color: var(--fg);
}
@media (prefers-color-scheme: dark) {
  .root {
    --bg: #18181b; --fg: #f4f4f5; --muted: #a1a1aa; --line: #3f3f46; --soft: #27272a;
    --accent: #9db0ff; --accent-fg: #111827; --live: #5eead4; --bad: #fca5a5; --focus: #9db0ff;
  }
}
button { font: inherit; color: inherit; cursor: pointer; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.toggle {
  position: fixed; right: 0.75rem; bottom: 0.75rem; z-index: 2147483646;
  padding: 0.4rem 0.8rem; border: 0; border-radius: 999px;
  background: var(--accent); color: var(--accent-fg); font-weight: 600;
  box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
}
.panel {
  position: fixed; right: 0.5rem; bottom: 3.25rem; z-index: 2147483647;
  width: min(44rem, calc(100vw - 1rem)); height: min(36rem, calc(100vh - 4rem));
  display: flex; flex-direction: column;
  background: var(--bg); border: 1px solid var(--line); border-radius: 0.5rem;
  box-shadow: 0 8px 30px rgb(0 0 0 / 0.3); overflow: hidden;
}
.panel[hidden] { display: none; }
header { display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.75rem; border-bottom: 1px solid var(--line); }
h2 { margin: 0; font-size: 1rem; flex: 1; }
h3 { margin: 1rem 0 0.25rem; font-size: 0.9rem; }
h3:first-child { margin-top: 0; }
.close, .link {
  border: 1px solid var(--line); background: var(--soft); border-radius: 0.25rem; padding: 0.1rem 0.5rem;
}
.link { color: var(--accent); }
[role="tablist"] { display: flex; flex-wrap: wrap; gap: 0.25rem; padding: 0.4rem 0.5rem; border-bottom: 1px solid var(--line); }
[role="tab"] { border: 0; background: none; padding: 0.25rem 0.5rem; border-radius: 0.25rem; color: var(--muted); }
[role="tab"][aria-selected="true"] { background: var(--soft); color: var(--fg); font-weight: 600; }
[role="tabpanel"] { flex: 1; overflow: auto; padding: 0.75rem; }
p { margin: 0.25rem 0; }
.muted { color: var(--muted); }
.live { color: var(--live); font-weight: 600; }
.bad { color: var(--bad); font-weight: 600; }
code, pre { font: 12.5px/1.45 ui-monospace, "Cascadia Code", Menlo, Consolas, monospace; }
pre {
  margin: 0.25rem 0 0.5rem; padding: 0.5rem; background: var(--soft); border-radius: 0.25rem;
  white-space: pre-wrap; overflow-wrap: anywhere;
}
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
caption { text-align: left; font-weight: 600; padding: 0.25rem 0; }
th, td { text-align: left; padding: 0.2rem 0.35rem; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; vertical-align: top; }
th { color: var(--muted); font-weight: 600; }
ul.tree { list-style: none; margin: 0; padding-left: 1rem; }
ul.tree.top { padding-left: 0; }
ul.tree li { margin: 0.15rem 0; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.15rem 0.75rem; margin: 0.25rem 0; }
dt { color: var(--muted); }
dd { margin: 0; overflow-wrap: anywhere; }
section.card { border: 1px solid var(--line); border-radius: 0.375rem; padding: 0.5rem; margin: 0 0 0.75rem; }
.track { display: block; width: 100%; height: 0.6rem; background: var(--soft); border-radius: 0.2rem; }
.bar { display: block; height: 100%; background: var(--accent); border-radius: 0.2rem; }
.bad-bar { background: var(--bad); }
`;
