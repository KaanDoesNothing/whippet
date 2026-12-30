/**
 * The playground's preview (decision 0337). A template's expressions are arbitrary code, so the server never runs
 * them. It stores the generated module and serves it to a frame with `sandbox="allow-scripts"` and a matching
 * `Content-Security-Policy: sandbox allow-scripts` header. The frame has an opaque origin: the code runs in the
 * visitor's own browser, cannot read the playground's cookies or pages, and renders the component there.
 */

/** How many modules are kept; the oldest is dropped first. Each is at most a few dozen kilobytes. */
const MAX_PREVIEWS = 200;
const previews = new Map<string, string>();

/** An id is the first 16 hex characters of the module's SHA-256, so the same template reuses its entry. */
const ID = /^[0-9a-f]{16}$/;

/** Where the frame loads the runtime that generated modules import. */
export const RUNTIME_URL = "/api/preview/runtime";

/**
 * Stores a generated module, already plain JavaScript, and returns its id.
 *
 * @example
 * ```ts
 * const id = storePreview('import * as $w from "whippet-lang/runtime"; ...');
 * ```
 */
export function storePreview(js: string): string {
  const id = new Bun.CryptoHasher("sha256").update(js).digest("hex").slice(0, 16);
  previews.delete(id);
  if (previews.size >= MAX_PREVIEWS) {
    const oldest = previews.keys().next();
    if (oldest.done !== true) previews.delete(oldest.value);
  }
  // The frame cannot resolve a bare specifier; the runtime is served next to the module.
  previews.set(id, js.replaceAll(/from\s*["']whippet-lang\/runtime["']/g, `from "${RUNTIME_URL}"`));
  return id;
}

/**
 * A stored module, or `null` for an unknown or malformed id.
 *
 * @example
 * ```ts
 * previewModule("0123456789abcdef"); // "import * as $w from \"/api/preview/runtime\"; ..."
 * ```
 */
export function previewModule(id: string): string | null {
  return ID.test(id) ? (previews.get(id) ?? null) : null;
}

/**
 * Runs inside the frame: imports the module, renders the component with no props and shows the HTML twice, as text
 * and rendered. It is sent as the source of this function, so it must not use anything from this module's scope.
 */
function boot(): void {
  const meta = document.querySelector('meta[name="whippet-module"]');
  const source = document.getElementById("source");
  const view = document.getElementById("view");
  const url = meta?.getAttribute("content");
  if (url === null || url === undefined || source === null || view === null) return;
  const show = (text: string) => {
    source.textContent = text;
  };
  import(url)
    .then(async (module: unknown) => {
      const component: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : null;
      const render: unknown =
        typeof component === "object" && component !== null ? Reflect.get(component, "render") : null;
      if (typeof render !== "function") throw new Error("The module has no component.");
      const html: unknown = await Reflect.apply(render, component, [{}, {}]);
      show(String(html));
      // Safe here only: the frame's opaque origin keeps this markup away from the playground.
      view.innerHTML = String(html);
    })
    .catch((error: unknown) => {
      show(`Could not render: ${error instanceof Error ? error.message : String(error)}`);
    });
}

const BOOT = `(${boot.toString()})();`;
const BOOT_HASH = new Bun.CryptoHasher("sha256").update(BOOT).digest("base64");

const STYLE = [
  "body { margin: 0; font: 14px/1.5 system-ui, sans-serif; color: #1f2328; background: #fff; }",
  "pre { margin: 0; padding: 0.75rem; white-space: pre-wrap; word-break: break-word; background: #f6f8fa; }",
  "h2 { margin: 0.75rem; font-size: 0.875rem; }",
  "#view { padding: 0 0.75rem 0.75rem; }",
].join("\n");
const STYLE_HASH = new Bun.CryptoHasher("sha256").update(STYLE).digest("base64");

/**
 * The frame's page for a stored module: the boot script inline, allowed by its hash, and a policy that keeps the
 * frame sandboxed even if it is opened on its own.
 *
 * @example
 * ```ts
 * const response = previewPage("0123456789abcdef", "http://localhost:4322");
 * ```
 */
export function previewPage(id: string, origin: string): Response {
  if (previewModule(id) === null)
    return new Response("This preview has expired. Edit the template again.", { status: 404 });
  const html = [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    `<meta name="whippet-module" content="/api/preview/module/${id}">`,
    `<style>${STYLE}</style>`,
    "<title>Preview</title></head><body>",
    '<h2>HTML</h2><pre id="source">Rendering…</pre>',
    '<h2>Rendered</h2><div id="view"></div>',
    `<script type="module">${BOOT}</script>`,
    "</body></html>",
  ].join("");
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      // An opaque origin with scripts and nothing else: no forms, no popups, no top navigation, no same-origin.
      "content-security-policy": [
        "sandbox allow-scripts",
        "default-src 'none'",
        `script-src ${origin} 'sha256-${BOOT_HASH}'`,
        `style-src 'sha256-${STYLE_HASH}'`,
        "img-src data:",
        `frame-ancestors ${origin}`,
      ].join("; "),
      "x-frame-options": "SAMEORIGIN",
      "cache-control": "no-store",
    },
  });
}

/**
 * Serves JavaScript to the sandboxed frame. Its origin is opaque, so module scripts are cross-origin requests and
 * need `Access-Control-Allow-Origin`. Nothing here is private: the module is what the visitor typed.
 *
 * @example
 * ```ts
 * return script(previewModule(id) ?? "");
 * ```
 */
export function script(code: string): Response {
  return new Response(code, {
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    },
  });
}

/**
 * The runtime is server code. The only server API a static component reaches while rendering is `@whippetHead`'s
 * `AsyncLocalStorage`, which has no browser build; one render at a time needs no more than this.
 */
const asyncHooksShim: Bun.BunPlugin = {
  name: "playground-async-hooks",
  setup(build) {
    build.onResolve({ filter: /^node:async_hooks$/ }, () => ({ path: "async_hooks", namespace: "playground-shim" }));
    build.onLoad({ filter: /.*/, namespace: "playground-shim" }, () => ({
      loader: "js",
      contents:
        "export class AsyncLocalStorage { run(store, fn, ...args) { const previous = this.store; this.store = store; " +
        "try { return fn(...args); } finally { this.store = previous; } } getStore() { return this.store; } }",
    }));
  },
};

let runtime: Promise<string> | null = null;

/**
 * The runtime that generated modules import, bundled for browsers once per process.
 *
 * @example
 * ```ts
 * return script(await previewRuntime());
 * ```
 */
export function previewRuntime(): Promise<string> {
  runtime ??= (async () => {
    const result = await Bun.build({
      entrypoints: [Bun.resolveSync("whippet-lang/runtime", import.meta.dir)],
      target: "browser",
      format: "esm",
      minify: true,
      plugins: [asyncHooksShim],
      // Text escaping calls `Bun.escapeHTML`; this does the same in the browser, character for character.
      banner:
        'globalThis.Bun ??= { escapeHTML: (s) => String(s).replace(/[&<>"\']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", \'"\': "&quot;", "\'": "&#x27;" })[c]) };',
    });
    const output = result.outputs[0];
    if (!result.success || output === undefined) throw new Error(result.logs.map(String).join("\n"));
    return output.text();
  })();
  runtime.catch(() => (runtime = null));
  return runtime;
}
