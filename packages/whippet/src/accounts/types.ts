/**
 * The shapes the accounts system stores (decision 0561): users and the hashed tokens that belong to them. A store
 * keeps both; the built-in ones are `memoryAccountStore()` and `sqliteAccountStore(db)`.
 */

/**
 * A value or a promise of it: store methods and handlers may be synchronous or asynchronous.
 *
 * @example
 * ```ts
 * const found: MaybePromise<number> = Promise.resolve(1);
 * ```
 */
export type MaybePromise<T> = T | Promise<T>;

/**
 * A user as the accounts system keeps them. `email` is always trimmed and lower case. `authVersion` goes up when
 * the user signs out everywhere or changes their password, which ends every other session, also cookie sessions.
 *
 * @example
 * ```ts
 * const user: AccountUser = {
 *   id: "u1", email: "ada@example.com", name: "Ada", passwordHash: null,
 *   emailVerifiedAt: null, authVersion: 1, createdAt: Date.now(), data: {},
 * };
 * ```
 */
export interface AccountUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  /** The `hashPassword()` result, or `null` for users who sign in only with a link, a code or OAuth. */
  readonly passwordHash: string | null;
  /** When the address was confirmed, in milliseconds since the epoch, or `null`. */
  readonly emailVerifiedAt: number | null;
  readonly authVersion: number;
  readonly createdAt: number;
  /** The app's own fields (a role, a plan), JSON-serialisable. */
  readonly data: Readonly<Record<string, unknown>>;
}

/**
 * What creating a user takes.
 *
 * @example
 * ```ts
 * const input: NewUser = { email: "ada@example.com", name: "Ada", passwordHash: await hashPassword("…") };
 * ```
 */
export interface NewUser {
  readonly email: string;
  readonly name: string;
  readonly passwordHash: string | null;
  readonly emailVerifiedAt?: number | null;
  readonly data?: Readonly<Record<string, unknown>>;
}

/**
 * The fields an update may change.
 *
 * @example
 * ```ts
 * const patch: UserPatch = { name: "Ada Lovelace" };
 * ```
 */
export type UserPatch = Partial<
  Pick<AccountUser, "email" | "name" | "passwordHash" | "emailVerifiedAt" | "authVersion" | "data">
>;

/**
 * What a token is for. `identity` links an OAuth account and never expires.
 *
 * @example
 * ```ts
 * const kind: TokenKind = "reset";
 * ```
 */
export type TokenKind = "reset" | "verify" | "email-change" | "remember" | "api" | "magic" | "code" | "identity";

/**
 * A stored token. `hash` is the SHA-256 (or, for short codes, the keyed HMAC) of the secret, never the secret
 * itself, so reading the store does not give anyone a usable token.
 *
 * @example
 * ```ts
 * const token: TokenRecord = {
 *   kind: "api", hash: "…", userId: "u1", expiresAt: null, createdAt: Date.now(),
 *   lastUsedAt: null, name: "CI", scopes: ["posts:read"], data: {},
 * };
 * ```
 */
export interface TokenRecord {
  readonly kind: TokenKind;
  readonly hash: string;
  readonly userId: string;
  /** Milliseconds since the epoch, or `null` for no expiry. */
  readonly expiresAt: number | null;
  readonly createdAt: number;
  readonly lastUsedAt: number | null;
  /** A label the user chose, for API tokens. */
  readonly name: string | null;
  readonly scopes: readonly string[];
  /** Small extra values: the new address of an email change, the attempts on a code. */
  readonly data: Readonly<Record<string, string | number>>;
}

/**
 * Where accounts live. Methods may return values or promises. `createUser` answers `null` when the address is
 * taken (a unique index makes that safe under concurrency). Deleting a user deletes their tokens. Ids are never
 * reused: use UUIDs or a key that never goes back (SQLite `AUTOINCREMENT`), and keep `createdAt` as it was set, since
 * sessions also check it to tell a later account under the same id from the deleted one (decision 0818).
 *
 * @example
 * ```ts
 * import { memoryAccountStore } from "whippet-lang/accounts";
 *
 * const store: AccountStore = memoryAccountStore();
 * ```
 */
export interface AccountStore {
  findUserById(id: string): MaybePromise<AccountUser | null>;
  findUserByEmail(email: string): MaybePromise<AccountUser | null>;
  createUser(user: NewUser): MaybePromise<AccountUser | null>;
  updateUser(id: string, patch: UserPatch): MaybePromise<AccountUser | null>;
  deleteUser(id: string): MaybePromise<void>;
  saveToken(token: TokenRecord): MaybePromise<void>;
  findToken(kind: TokenKind, hash: string): MaybePromise<TokenRecord | null>;
  updateToken(
    kind: TokenKind,
    hash: string,
    patch: Partial<Pick<TokenRecord, "lastUsedAt" | "data">>,
  ): MaybePromise<void>;
  deleteToken(kind: TokenKind, hash: string): MaybePromise<void>;
  deleteTokens(userId: string, kind: TokenKind): MaybePromise<void>;
  listTokens(userId: string, kind: TokenKind): MaybePromise<readonly TokenRecord[]>;
}
