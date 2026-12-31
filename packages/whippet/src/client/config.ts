/**
 * The public runtime config in the browser (decision 0416): `@whippetHead` writes it into every page as a JSON
 * script tag, and `publicConfig()` reads it. Only `runtimeConfig.public` is ever written there.
 */
import type { PublicRuntimeConfig } from "../index";

/** The id of the tag; the same constant as `PUBLIC_CONFIG_ID` on the server, repeated to keep this module tiny. */
const ID = "whippet-config";

let cache: PublicRuntimeConfig | null = null;

/**
 * The public part of the app's runtime config, in browser code. `{}` on the server and on pages without
 * `@whippetHead`. Read once and frozen.
 *
 * @example
 * ```ts
 * import { publicConfig } from "whippet-lang/client";
 *
 * const response = await fetch(`${publicConfig().apiBase}/search?q=bun`);
 * ```
 */
export function publicConfig(): PublicRuntimeConfig {
  if (cache !== null) return cache;
  const tag = typeof document === "undefined" ? null : document.getElementById(ID);
  // The tag holds JSON.stringify of `runtimeConfig.public`, which the app types by augmenting PublicRuntimeConfig.
  const value = (tag?.textContent ? JSON.parse(tag.textContent) : {}) as PublicRuntimeConfig;
  cache = Object.freeze(value);
  return cache;
}
