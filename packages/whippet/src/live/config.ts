/**
 * The plugin's `live` option and what the plugin hands to live components on each request (decision 0181).
 *
 * The configuration rides on the resolved context under a symbol, non-enumerable, so a live component rendered
 * anywhere in a request (a page, a layout, a file route) finds the keys and identity of the app that serves it,
 * and two apps in one process never share them.
 */
import type { ResolvedContext } from "../session/types";
import { parseDuration, type DurationString } from "../session/duration";
import type { Keyring } from "../server/keys";
import { parseSize, type SizeString } from "../server/size";

/**
 * What the `rateLimit` hook receives: the request, its context, and the component and action it calls. The
 * snapshot, identity, action name and arguments have been checked when it runs.
 *
 * @example
 * ```ts
 * const hook = ({ ctx, action }: LiveRequestInfo) => limiter.take(`${ctx.session.id ?? "guest"}:${action}`);
 * ```
 */
export interface LiveRequestInfo {
  readonly request: Request;
  readonly ctx: ResolvedContext;
  /** Component id, for example `views/Todos`. */
  readonly component: string;
  /** The action's name, or `""` for a refresh after `publish()` (decision 0424). */
  readonly action: string;
}

/**
 * The plugin's `live` option. Every field is optional.
 *
 * @example
 * ```ts
 * whippet({ secret, live: { expiry: "2h", maxBody: "64kb", rateLimit: ({ ctx }) => bucket.take(ctx.user?.id) } });
 * ```
 */
export interface LiveOptions {
  /** How long a snapshot stays valid: seconds, or a string such as `"2h"`. Defaults to `"2h"`. */
  readonly expiry?: number | DurationString;
  /** Largest accepted action request body: bytes, or a string such as `"64kb"`. At least 1 KB. Defaults to `"1mb"`. */
  readonly maxBody?: number | SizeString;
  /**
   * Identifies the deployed code; a snapshot from another build gets `409` and the page reloads. Defaults to
   * `WHIPPET_BUILD_ID` (set by `whippet build`), else a random id per process. Several processes serving one
   * deployment without `whippet build` must share it.
   */
  readonly buildId?: string;
  /**
   * Called before the guard of every action. Return `false` to refuse it with `429 Too Many Requests`.
   */
  readonly rateLimit?: (info: LiveRequestInfo) => boolean | Promise<boolean>;
}

/**
 * Everything a live render and the action endpoint need, resolved once per app.
 *
 * @example
 * ```ts
 * const config = liveConfig(options.live ?? {}, { keys, identity, production: false, log: console.error });
 * ```
 */
export interface LiveConfig {
  readonly keys: Promise<Keyring>;
  readonly identity: (ctx: ResolvedContext) => string;
  readonly buildId: string;
  /** Snapshot lifetime in seconds. */
  readonly expiry: number;
  readonly maxBody: number;
  readonly production: boolean;
  readonly log: (error: unknown, id: string) => void;
  readonly rateLimit: LiveOptions["rateLimit"];
}

const DEFAULT_EXPIRY = 2 * 3600;
const DEFAULT_MAX_BODY = 1024 * 1024;
/** One id per process, so a dev server restart invalidates the snapshots of the old process. */
const PROCESS_BUILD_ID = crypto.randomUUID();

/**
 * Resolves the `live` option with the plugin's keys, identity and error settings. Throws for bad values, so a
 * typo stops the server at startup.
 *
 * @example
 * ```ts
 * liveConfig({ expiry: "30m" }, { keys, identity: () => "guest", production: true, log: console.error }).expiry; // 1800
 * ```
 */
export function liveConfig(
  options: LiveOptions,
  base: Pick<LiveConfig, "keys" | "identity" | "production" | "log">,
): LiveConfig {
  const maxBody = options.maxBody === undefined ? DEFAULT_MAX_BODY : parseSize(options.maxBody, "live.maxBody");
  if (maxBody < 1024) {
    throw new Error(`whippet: live.maxBody: ${String(maxBody)} bytes is too small. Use at least 1024, or "1kb".`);
  }
  if (options.buildId === "")
    throw new Error("whippet: live.buildId: the build id is empty. Leave it out or name the build.");
  let buildId = options.buildId;
  return {
    ...base,
    // Read on first use: a built server sets WHIPPET_BUILD_ID in its entry, which may run after modules that
    // already created the plugin.
    get buildId() {
      const fromBuild = Bun.env.WHIPPET_BUILD_ID;
      buildId ??= fromBuild === undefined || fromBuild === "" ? PROCESS_BUILD_ID : fromBuild;
      return buildId;
    },
    expiry: options.expiry === undefined ? DEFAULT_EXPIRY : parseDuration(options.expiry, "live.expiry"),
    maxBody,
    rateLimit: options.rateLimit,
  };
}

const LIVE: unique symbol = Symbol.for("whippet.live");

/**
 * Attaches the app's live configuration to a request's resolved context, as a non-enumerable property.
 *
 * @example
 * ```ts
 * attachLive(context, config);
 * ```
 */
export function attachLive(context: ResolvedContext, config: LiveConfig): void {
  Object.defineProperty(context, LIVE, { value: config, enumerable: false });
}

/**
 * The live configuration of the request a context belongs to, or `undefined` outside the plugin.
 *
 * @example
 * ```ts
 * const config = liveOf($ctx.context);
 * ```
 */
export function liveOf(context: unknown): LiveConfig | undefined {
  if (typeof context !== "object" || context === null || !Object.hasOwn(context, LIVE)) return undefined;
  const value: unknown = Reflect.get(context, LIVE);
  // Only attachLive defines this symbol, always with a LiveConfig.
  return value as LiveConfig;
}
