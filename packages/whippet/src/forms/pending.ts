/**
 * The cap on live uploads a visitor holds without sending the form (decision 0482). Each upload keeps a file under
 * `tmp/` until its form saves it or the sweep removes it; without a cap one visitor could fill the disk within the
 * sweep's window. Counted in the app's storage when it is shared (SQLite, Redis, Postgres), so every process
 * counts together (decision 0705), else in this process.
 */
import { rootStorage } from "../storage/registry";
import type { RootStorage } from "../storage/storage";

/**
 * Pending uploads by owner (the visitor's identity and address).
 *
 * @example
 * ```ts
 * const pending = pendingUploads(20);
 * if (!(await pending.take("guest 203.0.113.9", "tmp/a", now + 3600))) return tooMany();
 * await pending.release("tmp/a"); // the form saved it
 * ```
 */
export interface PendingUploads {
  /** Records an upload until `expires` (seconds); `false` when the owner already holds the most allowed. */
  take(owner: string, key: string, expires: number): Promise<boolean>;
  /** Forgets an upload whose file was saved. */
  release(key: string): Promise<void>;
}

/** A storage key segment for any text: owners and keys hold `:` and `/`, which storage reads as separators. */
const digest = (text: string): string => new Bun.CryptoHasher("sha256").update(text).digest("base64url").slice(0, 22);

/**
 * Pending uploads in shared storage: `uploads:pending:<owner>:<upload>` until the token expires, and
 * `uploads:held:<upload>` naming the owner, for `release`. Counting is a listing, so two uploads of one owner that
 * arrive at the same instant on two processes may both pass the last place: the cap may be exceeded by the number of
 * processes, never more.
 */
function sharedPending(store: RootStorage, max: number): PendingUploads {
  const pending = store.at("uploads:pending");
  const held = store.at("uploads:held");
  return {
    async take(owner, key, expires) {
      const who = digest(owner);
      if ((await pending.keys(who)).length >= max) return false;
      const left = expires - Date.now() / 1000;
      // A token that has already expired holds no place.
      if (left <= 0) return true;
      const maxAge = Math.max(1, Math.ceil(left));
      await pending.set(`${who}:${digest(key)}`, 1, { maxAge });
      await held.set(digest(key), who, { maxAge });
      return true;
    },
    async release(key) {
      const who = await held.get<string>(digest(key));
      if (who === null) return;
      await pending.remove(`${who}:${digest(key)}`);
      await held.remove(digest(key));
    },
  };
}

/**
 * Pending uploads with at most `max` per owner, or no cap when `max` is `false`. Expired entries are dropped on
 * the owner's next upload, so memory is bounded by the owners seen within a token's lifetime.
 *
 * @example
 * ```ts
 * const pending = pendingUploads(2);
 * await pending.take("a", "tmp/1", Date.now() / 1000 + 60); // true
 * ```
 */
export function pendingUploads(max: number | false, store: () => RootStorage = rootStorage): PendingUploads {
  const local = localPending(max === false ? Infinity : max);
  return {
    take(owner, key, expires) {
      if (max === false) return Promise.resolve(true);
      const root = store();
      if (!root.locate("uploads:pending:x").driver.shared) return Promise.resolve(local.take(owner, key, expires));
      return sharedPending(root, max).take(owner, key, expires);
    },
    release(key) {
      if (max === false) return Promise.resolve();
      const root = store();
      if (!root.locate("uploads:held:x").driver.shared) {
        local.release(key);
        return Promise.resolve();
      }
      return sharedPending(root, max).release(key);
    },
  };
}

function localPending(max: number): {
  take(owner: string, key: string, expires: number): boolean;
  release(key: string): void;
} {
  const byOwner = new Map<string, Map<string, number>>();
  const ownerOf = new Map<string, string>();
  const drop = (owner: string, key: string): void => {
    const keys = byOwner.get(owner);
    keys?.delete(key);
    if (keys?.size === 0) byOwner.delete(owner);
    ownerOf.delete(key);
  };
  return {
    take(owner, key, expires) {
      const now = Date.now() / 1000;
      const keys = byOwner.get(owner) ?? new Map<string, number>();
      for (const [held, until] of keys) if (until <= now) drop(owner, held);
      if (keys.size >= max) return false;
      keys.set(key, expires);
      byOwner.set(owner, keys);
      ownerOf.set(key, owner);
      return true;
    },
    release(key) {
      const owner = ownerOf.get(key);
      if (owner !== undefined) drop(owner, key);
    },
  };
}
