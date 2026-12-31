/**
 * The app's storage, for code that runs outside a request: `storage()` in tasks, `cached()` and plain modules
 * (decision 0405). The plugin configures it at startup, like `content()` (the app created last wins).
 */
import { memoryDriver } from "./memory";
import { createStorage, type RootStorage, type Storage } from "./storage";

let current: RootStorage | null = null;

/**
 * Makes `store` the storage that {@link storage} returns. Called by the plugin and by `whippet task run`.
 * Returns the storage it replaces, or `null`.
 *
 * @example
 * ```ts
 * configureStorage(storageFromConfig(config.storage, root));
 * ```
 */
export function configureStorage(store: RootStorage | null): RootStorage | null {
  const previous = current;
  current = store;
  return previous;
}

/**
 * The app's storage, seen from `base` when one is given: `storage("cache")` reads and writes keys under `cache:`.
 * Before an app is created it is a memory storage of its own, so scripts and tests work without setup.
 *
 * @example
 * ```ts
 * import { storage } from "whippet-lang/storage";
 *
 * await storage("data").set("last-import", Date.now());
 * ```
 */
export function storage(base = ""): Storage {
  current ??= createStorage({ "": memoryDriver() });
  return base === "" ? current : current.at(base);
}

/**
 * The app's storage with its drivers, for locks and shared counters (decisions 0702 and 0705), which talk to the
 * driver that holds a key.
 *
 * @example
 * ```ts
 * const { driver } = rootStorage().locate("locks:report");
 * ```
 */
export function rootStorage(): RootStorage {
  current ??= createStorage({ "": memoryDriver() });
  return current;
}
