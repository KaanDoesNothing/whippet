/**
 * The page `whippet dev` shows instead of the app while the project does not compile or the server does not
 * start. Every message is escaped: code frames quote the template, which is full of `<` and `"`.
 */
import { escape } from "../server/escape";
import type { DevProblem } from "./dev-child";
import { DEV_SCRIPT_TAG } from "./dev-client";

const STYLE = `
:root { color-scheme: light dark; --bg: #fff; --fg: #1c1917; --muted: #57534e; --accent: #b91c1c; --panel: #f5f5f4; }
@media (prefers-color-scheme: dark) {
  :root { --bg: #1c1917; --fg: #f5f5f4; --muted: #a8a29e; --accent: #f87171; --panel: #292524; }
}
body { margin: 0; padding: 2rem 1rem; background: var(--bg); color: var(--fg); font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 60rem; margin: 0 auto; }
h1 { color: var(--accent); font-size: 1.5rem; margin: 0 0 0.5rem; }
h2 { font-size: 1rem; margin: 1.5rem 0 0.5rem; overflow-wrap: anywhere; }
p { color: var(--muted); margin: 0; }
pre { background: var(--panel); padding: 1rem; overflow-x: auto; font: 14px/1.5 ui-monospace, monospace; }
`;

/**
 * The overlay page for `problems`. It loads the reload script, so it disappears by itself once the files are
 * fixed.
 *
 * @example
 * ```ts
 * const html = overlayPage([{ title: "app/pages/index.whip", text: "error WHIP1001: ..." }]);
 * ```
 */
export function overlayPage(problems: readonly DevProblem[]): string {
  const count = problems.length === 1 ? "1 problem" : `${String(problems.length)} problems`;
  const sections = problems
    .map((problem) => `<section><h2>${escape(problem.title)}</h2><pre>${escape(problem.text)}</pre></section>`)
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Whippet: ${count}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>The app could not be built (${count})</h1>
<p>Fix the files below and save; this page reloads by itself.</p>
${sections}
</main>
${DEV_SCRIPT_TAG}
</body>
</html>
`;
}
