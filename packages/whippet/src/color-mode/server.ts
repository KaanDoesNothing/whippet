/**
 * The `colorMode` option (decision 0464): a tiny blocking script, served from the plugin with an immutable URL,
 * sets `light` or `dark` on `<html>` before the first paint, from the visitor's saved choice or the system's
 * `prefers-color-scheme`. It is a file, not inline code, so a strict Content-Security-Policy (`script-src 'self'`)
 * allows it; its settings travel as `data-w-*` attributes on the tag.
 */

/**
 * The `colorMode` option: `true` for the defaults, or settings.
 *
 * @example
 * ```ts
 * defineConfig({ secret, colorMode: { default: "system", attribute: "data-theme" } });
 * ```
 */
export type ColorModeOption =
  | boolean
  | {
      /** The mode before the visitor chooses one: `"system"` (default) follows `prefers-color-scheme`. */
      readonly default?: "system" | "light" | "dark";
      /** The `localStorage` key of the visitor's choice. Default `"whippet-color-mode"`. */
      readonly storageKey?: string;
      /**
       * Where the mode goes on `<html>`: `"class"` (default) adds `light` or `dark`, as Tailwind's `dark:` variant
       * expects with `@custom-variant dark (&:where(.dark, .dark *))`; `"data-theme"` sets that attribute.
       */
      readonly attribute?: "class" | "data-theme";
    };

/**
 * The resolved option.
 *
 * @example
 * ```ts
 * const config: ColorModeConfig = { default: "system", storageKey: "whippet-color-mode", attribute: "class" };
 * ```
 */
export interface ColorModeConfig {
  readonly default: "system" | "light" | "dark";
  readonly storageKey: string;
  readonly attribute: "class" | "data-theme";
}

/**
 * The script, written by hand and kept short: it runs before anything is painted, on every page. It must not throw
 * where storage is blocked, and it records the preference for the `colorMode` store.
 */
export const COLOR_MODE_SCRIPT =
  "(function(){var s=document.currentScript,h=document.documentElement," +
  'k=s&&s.getAttribute("data-w-color-key")||"whippet-color-mode",' +
  'a=s&&s.getAttribute("data-w-color-attribute")||"class",' +
  'p=s&&s.getAttribute("data-w-color-default")||"system",v=null;' +
  "try{v=localStorage.getItem(k)}catch(e){}" +
  'if(v==="light"||v==="dark"||v==="system")p=v;' +
  'var m=p==="system"?(window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):p;' +
  'if(a==="class"){h.classList.remove(m==="dark"?"light":"dark");h.classList.add(m)}else h.setAttribute(a,m);' +
  'h.style.colorScheme=m;h.setAttribute("data-w-color-preference",p)})();\n';

const KEY = /^[\w.:-]{1,64}$/;

function fail(key: string, problem: string, fix: string): never {
  throw new TypeError(`whippet: colorMode.${key}: ${problem}. ${fix}.`);
}

/**
 * Checks the option and fills in defaults, or returns `null` when color mode is off.
 *
 * @example
 * ```ts
 * colorModeConfig(true); // { default: "system", storageKey: "whippet-color-mode", attribute: "class" }
 * ```
 */
export function colorModeConfig(option: ColorModeOption | undefined): ColorModeConfig | null {
  if (option === undefined || option === false) return null;
  const given = option === true ? {} : option;
  const fallback = given.default ?? "system";
  const storageKey = given.storageKey ?? "whippet-color-mode";
  const attribute = given.attribute ?? "class";
  // The types rule these out, but a plain JavaScript config is not type checked.
  if (!["system", "light", "dark"].includes(fallback))
    fail("default", "is not a mode", 'Use "system", "light" or "dark"');
  if (!KEY.test(storageKey)) fail("storageKey", "is not a short key", "Use letters, digits, -, _, . or :");
  if (!["class", "data-theme"].includes(attribute)) fail("attribute", "is unknown", 'Use "class" or "data-theme"');
  return { default: fallback, storageKey, attribute };
}

/**
 * The color mode script of one plugin: the tag for every page's head and the handler that serves it.
 *
 * @example
 * ```ts
 * const mode = colorModeAsset(config, "/_whippet");
 * mode.tag; // '<script src="/_whippet/color-mode.1a2b….js" data-w-color-mode ...></script>'
 * ```
 */
export interface ColorModeAsset {
  readonly tag: string;
  readonly serve: (request: Request) => Response | null;
}

/**
 * Creates the color mode script of a plugin. The URL holds a hash of the script, so it is cached for good.
 *
 * @example
 * ```ts
 * const mode = colorModeAsset(colorModeConfig(true)!, "/_whippet");
 * ```
 */
export function colorModeAsset(config: ColorModeConfig, path: string): ColorModeAsset {
  const hash = new Bun.CryptoHasher("sha256").update(COLOR_MODE_SCRIPT).digest("hex").slice(0, 16);
  const url = `${path}/color-mode.${hash}.js`;
  // Every value was checked against a pattern without quotes or `<`; the path is `[\w\-./]` (checked at startup).
  const tag =
    `<script src="${url}" data-w-color-mode data-w-color-key="${config.storageKey}" ` +
    `data-w-color-attribute="${config.attribute}" data-w-color-default="${config.default}"></script>`;
  return {
    tag,
    serve(request) {
      if (request.method !== "GET" && request.method !== "HEAD") return null;
      if (new URL(request.url).pathname !== url) return null;
      return new Response(request.method === "HEAD" ? null : COLOR_MODE_SCRIPT, {
        headers: {
          "content-type": "text/javascript; charset=utf-8",
          "cache-control": "public, max-age=31536000, immutable",
          "x-content-type-options": "nosniff",
        },
      });
    },
  };
}
