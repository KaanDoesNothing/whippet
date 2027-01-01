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
 *
 * It also makes plain buttons theme toggles, without the browser runtime (decision 0925): a click on an element
 * with `data-color-toggle` switches between light and dark, or to the mode it names (`data-color-toggle="system"`),
 * remembers the choice, tells the `colorMode` store with the same event `setColorMode` sends, and sets
 * `aria-pressed` on every such element (dark for a bare toggle, its own mode for a named one) once the document is
 * parsed, after each change (its own or the store's, through that event) and after smooth navigation swaps a page
 * in (`whippet:navigated`), so the browser runtime needs no code for these buttons.
 */
export const COLOR_MODE_SCRIPT =
  '(function(){var d=document,s=d.currentScript,h=d.documentElement,G="getAttribute",S="setAttribute",' +
  'L="addEventListener",D="dark",W="light",N="data-color-toggle",Q="["+N+"]",P="data-w-color-preference",' +
  'E="whippet:color-mode",M=/^(light|dark|system)$/,' +
  'g=function(n){return s[G]("data-w-color-"+n)},' +
  'k=g("key"),a=g("attribute"),p=g("default"),v,l;' +
  "try{v=(l=localStorage).getItem(k)}catch(e){}" +
  "M.test(v)&&(p=v);" +
  'function m(p){return p=="system"?matchMedia("(prefers-color-scheme:dark)").matches?D:W:p}' +
  "function u(p){var x=m(p),c=h.classList;" +
  'a=="class"?(c.remove(W,D),c.add(x)):h[S](a,x);' +
  "h.style.colorScheme=x;h[S](P,p);return x}" +
  "function y(p){p=h[G](P);d.querySelectorAll(Q).forEach(function(b,t){t=b[G](N);" +
  'b[S]("aria-pressed",t?t==p:m(p)==D)})}' +
  'u(p);d[L]("DOMContentLoaded",y);d[L]("whippet:navigated",y);d[L](E,y);' +
  'd[L]("click",function(e,b,t){if(b=(e=e.target).closest&&e.closest(Q)){' +
  "M.test(t=b[G](N))||(t=m(h[G](P))==D?W:D);" +
  "try{l.setItem(k,t)}catch(e){}" +
  "d.dispatchEvent(new CustomEvent(E,{detail:{preference:t,value:u(t)}}))}})})()";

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
