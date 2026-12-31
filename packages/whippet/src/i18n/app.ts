/**
 * The i18n of the running app, for code that renders outside a request: `renderEmail(T, props, { locale })` in a
 * task, a job or a script (decision 0595). The plugin registers it at startup, as the storage and runtime config
 * registries do; with several apps in one process, the last one created wins.
 */
import type { I18n } from "./request";

let current: I18n | null = null;

/**
 * Registers the app's i18n. Called by the plugin when the config has `i18n`.
 *
 * @example
 * ```ts
 * setAppI18n(createI18n(options.i18n, root));
 * ```
 */
export function setAppI18n(i18n: I18n): void {
  current = i18n;
}

/**
 * The running app's i18n, or `null` when no app with `i18n` has started in this process.
 *
 * @example
 * ```ts
 * await appI18n()?.run("de", () => render());
 * ```
 */
export function appI18n(): I18n | null {
  return current;
}
