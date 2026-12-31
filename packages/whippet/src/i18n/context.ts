/**
 * The locale of the request being answered (decision 0293), read by `t()` and `localePath()` from
 * `whippet-lang/i18n`. Like `@whippetHead` (server/head.ts), it lives in an AsyncLocalStorage that the plugin fills
 * around a page's middleware, `@route` loads and render, so templates call `t()` without new syntax and without
 * passing the locale down through props.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { I18nConfig } from "./config";
import type { Catalog } from "./messages";
import { setFormatLocale } from "../format/index";

/**
 * What `t()` needs about the current request.
 *
 * @example
 * ```ts
 * const state: LocaleState = { locale: "de", config, messages: de, fallback: en };
 * ```
 */
export interface LocaleState {
  readonly locale: string;
  readonly config: I18nConfig;
  /** The catalog of `locale`. */
  readonly messages: Catalog;
  /** The catalog of the default locale, for keys `messages` lacks. */
  readonly fallback: Catalog;
}

// One store per process, shared through the global registry: a bundled copy of this module (a built server loaded
// next to the package, decision 0632) sets the format hook too, and it must read the locale `withLocale` set here.
const STORE = Symbol.for("whippet.i18n.locale-store");
const shared: unknown = Reflect.get(globalThis, STORE);
// Only this module stores a value under the symbol.
const store =
  shared instanceof AsyncLocalStorage
    ? (shared as AsyncLocalStorage<LocaleState>)
    : new AsyncLocalStorage<LocaleState>();
Reflect.set(globalThis, STORE, store);
// `whippet-lang/format` formats in the request's locale on the server (decision 0512).
setFormatLocale(() => store.getStore()?.locale);

/**
 * Runs `fn` with `state` as the current locale.
 *
 * @example
 * ```ts
 * const html = await withLocale(state, () => renderEntry(entry, request));
 * ```
 */
export function withLocale<T>(state: LocaleState, fn: () => T): T {
  return store.run(state, fn);
}

/**
 * The current request's locale state, or `undefined` outside a request of an app with `i18n`.
 *
 * @example
 * ```ts
 * currentLocale()?.locale; // "de"
 * ```
 */
export function currentLocale(): LocaleState | undefined {
  return store.getStore();
}
