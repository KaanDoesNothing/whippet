/**
 * Maintenance mode state (decision 0585): one value in storage, written by `whippet down` and removed by
 * `whippet up`, read by every server process of the app. Only a hash of the bypass secret is stored.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { RootStorage, Storage } from "../storage/storage";

/**
 * What `whippet down` stores.
 *
 * @example
 * ```ts
 * const state: MaintenanceState = { since: "2026-12-30T10:00:00.000Z", retry: 60, secret: null, message: null };
 * ```
 */
export interface MaintenanceState {
  /** When the app went down, ISO 8601. */
  readonly since: string;
  /** Seconds for the `Retry-After` header, or `null` to leave it out. */
  readonly retry: number | null;
  /** The SHA-256 hash of the bypass secret, hex, or `null` when there is none. */
  readonly secret: string | null;
  /** A line shown on the built-in 503 page. */
  readonly message: string | null;
}

/** The storage base of the state; the key is `maintenance:state`. */
export const MAINTENANCE_BASE = "maintenance";

/** The bypass cookie's name. */
export const MAINTENANCE_COOKIE = "whippet_maintenance";

/** Where the state lives when `maintenance` is mounted on memory, relative to the project root. */
export const MAINTENANCE_FILE = ".whippet/maintenance.json";

/**
 * What the state is kept in: a view of the app's storage, or the file fallback.
 *
 * @example
 * ```ts
 * const store: MaintenanceStore = storage("maintenance");
 * ```
 */
export type MaintenanceStore = Pick<Storage, "get" | "set" | "remove">;

/** The fallback: one JSON file, read on demand, so a server that is never taken down creates nothing. */
function fileStore(path: string): MaintenanceStore {
  return {
    get: <T>() => {
      // The file holds what `set` wrote; readMaintenance checks the shape before using it.
      const value = existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : null;
      return Promise.resolve(value);
    },
    set: (_key, value) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(
        path,
        `${JSON.stringify(value)}
`,
      );
      return Promise.resolve();
    },
    remove: () => {
      rmSync(path, { force: true });
      return Promise.resolve();
    },
  };
}

/**
 * The SHA-256 hash of a bypass secret, hex.
 *
 * @example
 * ```ts
 * hashSecret("let-me-in"); // "8d1f…"
 * ```
 */
export function hashSecret(secret: string): string {
  return new Bun.CryptoHasher("sha256").update(secret).digest("hex");
}

/**
 * The storage that holds the state: the app's storage at `maintenance`, or, when that is memory (which other
 * processes cannot see), the file `.whippet/maintenance.json`, so `whippet down` works without configuring storage.
 *
 * @example
 * ```ts
 * const store = maintenanceStorage(engine.storage, root);
 * await readMaintenance(store);
 * ```
 */
export function maintenanceStorage(root: RootStorage, projectRoot: string): MaintenanceStore {
  // Mounts come longest first, so the first that covers `maintenance:` is the one that stores the state.
  const mount = root.mounts.find(
    (candidate) => candidate.base === "" || `${MAINTENANCE_BASE}:`.startsWith(`${candidate.base}:`),
  );
  if (mount !== undefined && mount.driver !== "memory") return root.at(MAINTENANCE_BASE);
  return fileStore(join(projectRoot, MAINTENANCE_FILE));
}

const isState = (value: unknown): value is MaintenanceState =>
  typeof value === "object" && value !== null && "since" in value && typeof value.since === "string";

/**
 * The stored state, or `null` while the app is up. A value that is not a state counts as up.
 *
 * @example
 * ```ts
 * const state = await readMaintenance(store);
 * if (state !== null) console.log(`down since ${state.since}`);
 * ```
 */
export async function readMaintenance(store: MaintenanceStore): Promise<MaintenanceState | null> {
  const value = await store.get("state");
  return isState(value) ? value : null;
}

/**
 * Takes the app down: stores the state with the secret hashed.
 *
 * @example
 * ```ts
 * await goDown(store, { secret: "let-me-in", retry: 60 });
 * ```
 */
export async function goDown(
  store: MaintenanceStore,
  options: { readonly secret?: string; readonly retry?: number; readonly message?: string; readonly now?: Date },
): Promise<MaintenanceState> {
  const state: MaintenanceState = {
    since: (options.now ?? new Date()).toISOString(),
    retry: options.retry ?? null,
    secret: options.secret === undefined ? null : hashSecret(options.secret),
    message: options.message ?? null,
  };
  await store.set("state", state);
  return state;
}

/**
 * Brings the app back up. Returns whether it was down.
 *
 * @example
 * ```ts
 * await goUp(store); // true
 * ```
 */
export async function goUp(store: MaintenanceStore): Promise<boolean> {
  const was = (await readMaintenance(store)) !== null;
  await store.remove("state");
  return was;
}
