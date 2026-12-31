/**
 * The browser side of `whippet dev`: a small script that listens for reload events, and the tag that adds it
 * to HTML pages. The script is served from {@link DEV_SCRIPT_PATH} rather than inlined, so a page with a
 * `script-src 'self'` Content Security Policy still reloads. Nothing here is ever part of a production response.
 */

/** Where the dev command serves its own files; chosen so it cannot clash with the plugin's `/_whippet`. */
export const DEV_PREFIX = "/__whippet/dev";

/** URL of the reload script. */
export const DEV_SCRIPT_PATH = `${DEV_PREFIX}/client.js`;

/** URL of the Server-Sent Events stream the script listens to. */
export const DEV_EVENTS_PATH = `${DEV_PREFIX}/events`;

/**
 * The reload script. `hello` carries the current build id when the stream (re)connects: a different id than
 * the first one seen means a rebuild happened while the page was disconnected, so it reloads then too.
 */
export const DEV_SCRIPT = `// whippet dev: reloads this page when the project changes. Never served in production.
const events = new EventSource(${JSON.stringify(DEV_EVENTS_PATH)});
let build = null;
events.addEventListener("hello", (event) => {
  if (build !== null && build !== event.data) location.reload();
  build = event.data;
});
events.addEventListener("reload", () => location.reload());
// The DevTools panel (decision 0440): the button in the corner, or Shift+Alt+D.
import("/__whippet/devtools/panel.js");
`;

/** The tag that loads {@link DEV_SCRIPT}. */
export const DEV_SCRIPT_TAG = `<script type="module" src="${DEV_SCRIPT_PATH}"></script>`;

/**
 * Adds the reload script tag to an HTML document: before the last `</body>`, else before `</html>`, else at
 * the end (a fragment). Matching is case-insensitive.
 *
 * @example
 * ```ts
 * injectDevScript("<html><body><p>Hi</p></body></html>");
 * // '<html><body><p>Hi</p><script type="module" src="/__whippet/dev/client.js"></script></body></html>'
 * ```
 */
export function injectDevScript(html: string): string {
  const lower = html.toLowerCase();
  for (const marker of ["</body>", "</html>"]) {
    const index = lower.lastIndexOf(marker);
    if (index !== -1) return html.slice(0, index) + DEV_SCRIPT_TAG + html.slice(index);
  }
  return html + DEV_SCRIPT_TAG;
}

/**
 * Whether a response is an HTML page that should get the reload script. Other responses (JSON, CSS, images,
 * redirects, empty bodies) pass through untouched.
 *
 * @example
 * ```ts
 * isHtmlResponse(new Response("<p>Hi</p>", { headers: { "content-type": "text/html" } }), "GET"); // true
 * ```
 */
export function isHtmlResponse(response: Response, method: string): boolean {
  if (method === "HEAD" || response.status === 204 || response.status === 304 || response.body === null) return false;
  const type = response.headers.get("content-type") ?? "";
  return /^\s*text\/html\b/i.test(type);
}
