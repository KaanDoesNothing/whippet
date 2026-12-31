/**
 * Runtime config (decisions 0415 and 0416): the `runtimeConfig` option holds defaults; environment variables
 * override them when the server starts (`WHIPPET_SECRET_KEY` sets `secretKey`, `WHIPPET_PUBLIC_API_BASE` sets
 * `public.apiBase`). The whole object is `ctx.config` on the server; only `public` ever reaches the browser.
 */
import type { PublicRuntimeConfig, RuntimeConfig } from "./index";

/**
 * A JSON value, as runtime config holds.
 *
 * @example
 * ```ts
 * const value: JsonValue = { retries: 3, hosts: ["a", "b"] };
 * ```
 */
export type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/**
 * The `runtimeConfig` option: defaults for every key, with browser-safe values under `public`.
 *
 * @example
 * ```ts
 * const runtimeConfig: RuntimeConfigOption = { secretKey: "", public: { apiBase: "/api" } };
 * ```
 */
export type RuntimeConfigOption = Readonly<Record<string, JsonValue>> & {
  readonly public?: Readonly<Record<string, JsonValue>>;
};

/** The prefix of every variable that overrides runtime config. */
export const ENV_PREFIX = "WHIPPET_";

/**
 * Variables Whippet itself reads, which no runtime config key may map to: `runtimeConfig.secret` would otherwise
 * be overridden by the app's signing secret.
 */
const RESERVED = new Set(["SECRET", "BUILD_ID", "PRERENDER", "SHUTDOWN_TIMEOUT", "STATIC"]);

/**
 * The environment variable of a config key path: camelCase becomes UPPER_SNAKE_CASE and levels join with `_`.
 *
 * @example
 * ```ts
 * envName(["public", "apiBase"]); // "WHIPPET_PUBLIC_API_BASE"
 * ```
 */
export function envName(path: readonly string[]): string {
  const words = path.map((key) =>
    key
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .replace(/[^A-Za-z0-9]+/g, "_")
      .toUpperCase(),
  );
  return ENV_PREFIX + words.join("_");
}

function fail(path: readonly string[], problem: string): never {
  throw new TypeError(`whippet: runtimeConfig.${path.join(".")}: ${problem}`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Converts an environment value to the type of the default it replaces. */
function fromEnv(path: readonly string[], fallback: unknown, raw: string): JsonValue {
  const name = envName(path);
  if (typeof fallback === "string") return raw;
  if (typeof fallback === "number") {
    const number = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(number)) {
      return fail(path, `${name}=${JSON.stringify(raw)} is not a number. Set it to a number such as 3.`);
    }
    return number;
  }
  if (typeof fallback === "boolean") {
    if (raw === "true" || raw === "1") return true;
    if (raw === "false" || raw === "0") return false;
    return fail(path, `${name}=${JSON.stringify(raw)} is not a boolean. Set it to true or false.`);
  }
  try {
    return check(path, JSON.parse(raw));
  } catch (error) {
    if (error instanceof TypeError && error.message.startsWith("whippet:")) throw error;
    return fail(path, `${name} is not valid JSON. Set it to JSON of the same shape as the default.`);
  }
}

/** Checks that `value` is JSON and returns a frozen copy. */
function check(path: readonly string[], value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return fail(path, "must be a finite number.");
    return value;
  }
  if (Array.isArray(value)) return Object.freeze(value.map((item, i) => check([...path, String(i)], item)));
  if (isPlainObject(value)) {
    const copy: Record<string, JsonValue> = {};
    for (const [key, item] of Object.entries(value)) copy[key] = check([...path, key], item);
    return Object.freeze(copy);
  }
  return fail(
    path,
    `is ${typeof value}; runtime config holds JSON values only (strings, numbers, booleans, null, arrays, objects).`,
  );
}

/** Applies environment overrides to every leaf of `defaults`; objects are walked, so each leaf has a variable. */
function override(
  path: readonly string[],
  defaults: Readonly<Record<string, unknown>>,
  env: Readonly<Record<string, string | undefined>>,
): Record<string, JsonValue> {
  const result: Record<string, JsonValue> = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const at = [...path, key];
    const name = envName(at);
    if (RESERVED.has(name.slice(ENV_PREFIX.length))) {
      return fail(at, `maps to ${name}, which Whippet reads itself. Rename the key.`);
    }
    const raw = env[name];
    if (isPlainObject(fallback) && raw === undefined) {
      result[key] = Object.freeze(override(at, fallback, env));
    } else {
      result[key] = raw === undefined ? check(at, fallback) : fromEnv(at, fallback, raw);
    }
  }
  return result;
}

/**
 * Resolves the `runtimeConfig` option against the environment and checks it: every value must be JSON, each
 * variable must parse as the type of its default (`WHIPPET_PORT=abc` for a number default stops startup), `public`
 * must be an object, and no key may map to a variable Whippet reads itself. The result is deeply frozen.
 *
 * @example
 * ```ts
 * resolveRuntimeConfig({ apiKey: "", public: { apiBase: "/api" } }, { WHIPPET_API_KEY: "k" });
 * // { apiKey: "k", public: { apiBase: "/api" } }
 * ```
 */
export function resolveRuntimeConfig(
  option: unknown,
  env: Readonly<Record<string, string | undefined>>,
): RuntimeConfig {
  if (option !== undefined && !isPlainObject(option)) {
    throw new TypeError('whippet: runtimeConfig: must be an object. Write runtimeConfig: { apiKey: "", public: {} }.');
  }
  const defaults: Record<string, unknown> = { ...option };
  const publicPart: unknown = defaults.public ?? {};
  if (!isPlainObject(publicPart)) return fail(["public"], "must be an object of browser-safe values.");
  defaults.public = publicPart;
  // Every field was checked to be JSON; the app describes its fields by augmenting RuntimeConfig.
  return Object.freeze(override([], defaults, env)) as unknown as RuntimeConfig;
}

let current: RuntimeConfig | null = null;

/**
 * Makes `config` the one {@link runtimeConfig} returns. Called by the plugin at startup and by
 * `whippet task run`.
 *
 * @example
 * ```ts
 * configureRuntimeConfig(resolveRuntimeConfig(options.runtimeConfig, Bun.env));
 * ```
 */
export function configureRuntimeConfig(config: RuntimeConfig | null): void {
  current = config;
}

/**
 * The app's runtime config outside a request (tasks, plain modules); inside one, use `ctx.config`. Before an app
 * is created it is the empty config.
 *
 * @example
 * ```ts
 * import { runtimeConfig } from "whippet-lang/config";
 *
 * const response = await fetch(`${runtimeConfig().public.apiBase}/health`);
 * ```
 */
export function runtimeConfig(): RuntimeConfig {
  current ??= resolveRuntimeConfig(undefined, {});
  return current;
}

/** The id of the script tag that carries the public config to the browser. */
export const PUBLIC_CONFIG_ID = "whippet-config";

/**
 * The `<script type="application/json">` tag with the public part of the config, for `@whippetHead`. `<`, `>` and
 * `&` are escaped as `\u003c` and so on, so no value can close the tag; the browser never runs this tag. Empty when there is nothing public.
 *
 * @example
 * ```ts
 * publicConfigTag({ apiBase: "/api" });
 * // '<script type="application/json" id="whippet-config">{"apiBase":"/api"}</script>'
 * ```
 */
export function publicConfigTag(publicConfig: PublicRuntimeConfig): string {
  if (Object.keys(publicConfig).length === 0) return "";
  const json = JSON.stringify(publicConfig).replace(
    /[<>&]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  return `<script type="application/json" id="${PUBLIC_CONFIG_ID}">${json}</script>`;
}
