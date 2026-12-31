/**
 * Flag overrides in storage and `ctx.flags` (decisions 0547 and 0548). Overrides live under `flags:<name>` in the
 * app's storage, so mounting a shared driver at `flags` (Redis, SQLite) lets `whippet flags set` and every server
 * process see them. Each process keeps the overrides in memory and reads them again in the background when they
 * are older than `refresh` (5 seconds), so deciding a flag never waits for storage after the first request.
 */
import type { Flags } from "../index";
import type { ResolvedContext } from "../session/types";
import type { Storage } from "../storage/storage";
import { decideFlag, type FlagOverride, type FlagsOption } from "./define";

/** Where overrides are stored. */
export const FLAGS_BASE = "flags";

const REFRESH_MS = 5000;

/**
 * The flags of one app: definitions and the overrides of this process.
 *
 * @example
 * ```ts
 * const state = createFlagState({ newCheckout: { default: false } }, () => storage());
 * await state.ready();
 * ```
 */
export interface FlagState {
  readonly definitions: FlagsOption;
  /** Resolves once overrides were read at least once; later calls refresh in the background when they are old. */
  ready(): Promise<void>;
  /** The override of a flag in this process's copy, or `null`. */
  override(name: string): FlagOverride | null;
  /** Sets (`true`/`false`) or removes (`null`) an override, for everyone or for one identity. */
  set(name: string, value: boolean | null, identity?: string): Promise<void>;
  /** Reads every override from storage now. */
  reload(): Promise<void>;
}

function checkName(definitions: FlagsOption, name: string): void {
  if (!Object.hasOwn(definitions, name)) {
    const known = Object.keys(definitions);
    throw new TypeError(
      `whippet: flags: there is no flag "${name}". ` +
        (known.length === 0 ? "Define it under `flags` in whippet.config.ts." : `Known flags: ${known.join(", ")}.`),
    );
  }
}

function asOverride(value: unknown): FlagOverride | null {
  if (typeof value !== "object" || value === null) return null;
  const raw: unknown = Reflect.get(value, "value");
  const identities: unknown = Reflect.get(value, "identities");
  const map: Record<string, boolean> = {};
  if (typeof identities === "object" && identities !== null) {
    for (const [key, entry] of Object.entries(identities)) if (typeof entry === "boolean") map[key] = entry;
  }
  return { value: typeof raw === "boolean" ? raw : null, identities: map };
}

/**
 * Creates the flag state of an app. `store` gives the app's storage when it is needed, so a test can swap it.
 *
 * @example
 * ```ts
 * const state = createFlagState(checkFlags(config.flags ?? {}), () => engine.storage);
 * ```
 */
export function createFlagState(definitions: FlagsOption, store: () => Storage, refresh = REFRESH_MS): FlagState {
  let overrides = new Map<string, FlagOverride>();
  let loadedAt = -Infinity;
  let loading: Promise<void> | null = null;
  const names = Object.keys(definitions);

  const reload = (): Promise<void> => {
    loading ??= (async () => {
      const storage = store().at(FLAGS_BASE);
      const next = new Map<string, FlagOverride>();
      for (const name of names) {
        const override = asOverride(await storage.get(name));
        if (override !== null) next.set(name, override);
      }
      overrides = next;
      loadedAt = Date.now();
    })().finally(() => {
      loading = null;
    });
    return loading;
  };

  return {
    definitions,
    reload,
    ready() {
      if (names.length === 0) return Promise.resolve();
      if (loadedAt === -Infinity) return reload();
      // Stale overrides are used while new ones load; a failed background read keeps the old ones.
      if (Date.now() - loadedAt > refresh) void reload().catch(() => undefined);
      return Promise.resolve();
    },
    override: (name) => overrides.get(name) ?? null,
    async set(name, value, identity) {
      checkName(definitions, name);
      const storage = store().at(FLAGS_BASE);
      const current = asOverride(await storage.get(name)) ?? { value: null, identities: {} };
      let identities: Record<string, boolean> = { ...current.identities };
      let global = current.value;
      if (identity === undefined) global = value;
      else if (value === null)
        identities = Object.fromEntries(Object.entries(identities).filter(([key]) => key !== identity));
      else identities[identity] = value;
      const next: FlagOverride = { value: global, identities };
      if (next.value === null && Object.keys(identities).length === 0) await storage.remove(name);
      else await storage.set(name, next);
      // This process sees its own change at once; others within `refresh`.
      const copy = new Map(overrides);
      if (next.value === null && Object.keys(identities).length === 0) copy.delete(name);
      else copy.set(name, next);
      overrides = copy;
    },
  };
}

/** The object of getters as the app's `Flags`: one getter per flag the app declared, and no other fields. */
function asFlags(values: unknown): Flags {
  // `Flags` is filled by the app's declaration merging, which this module cannot see; the getters match it.
  return values as Flags;
}

/**
 * The values of every flag for one request: `ctx.flags`. Each value is decided the first time it is read. Public
 * flags are enumerable and the only ones `JSON.stringify` shows; the others are hidden from spreading and
 * serialising, so passing `ctx.flags` to the browser by mistake reveals nothing private.
 *
 * @example
 * ```ts
 * const flags = flagValues(state, ctx, () => identity(ctx));
 * if (flags.newCheckout) showNewCheckout();
 * ```
 */
export function flagValues(state: FlagState, ctx: ResolvedContext, identity: () => string): Flags {
  const target = Object.create(null) as object;
  const decided = new Map<string, boolean>();
  for (const [name, definition] of Object.entries(state.definitions)) {
    Object.defineProperty(target, name, {
      enumerable: definition.public === true,
      get() {
        let value = decided.get(name);
        if (value === undefined) {
          value = decideFlag(name, definition, state.override(name), { identity: identity(), ctx });
          decided.set(name, value);
        }
        return value;
      },
    });
  }
  return asFlags(Object.freeze(target));
}

/**
 * The public flags of a request as a plain object, for a `@client` section or a data attribute.
 *
 * @example
 * ```ts
 * const browserFlags = publicFlags(ctx); // { darkLaunch: true }
 * ```
 */
export function publicFlags(ctx: { readonly flags: Flags }): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const [name, value] of Object.entries(ctx.flags)) if (typeof value === "boolean") out[name] = value;
  return out;
}

let current: FlagState | null = null;

/**
 * Sets the app's flag state; the plugin calls it at startup. Returns the previous one.
 *
 * @example
 * ```ts
 * configureFlags(createFlagState({}, () => storage()));
 * ```
 */
export function configureFlags(state: FlagState | null): FlagState | null {
  const previous = current;
  current = state;
  return previous;
}

/**
 * The app's flag state, or `null` before an app with `flags` was created.
 *
 * @example
 * ```ts
 * currentFlags()?.definitions;
 * ```
 */
export function currentFlags(): FlagState | null {
  return current;
}

/**
 * Turns a flag on or off at runtime, for everyone or for one identity; `null` removes the override. The change is
 * stored, so it outlives restarts and reaches other processes that share the storage.
 *
 * @example
 * ```ts
 * import { setFlag } from "whippet-lang/flags";
 *
 * await setFlag("newCheckout", true); // everyone
 * await setFlag("newCheckout", false, { identity: "user-42" });
 * await setFlag("newCheckout", null); // back to the rules
 * ```
 */
export function setFlag(
  name: string,
  value: boolean | null,
  options: { readonly identity?: string } = {},
): Promise<void> {
  if (current === null) {
    throw new Error("whippet: flags: no app with `flags` has started. Define flags in whippet.config.ts first.");
  }
  return current.set(name, value, options.identity);
}
