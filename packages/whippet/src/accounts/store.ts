/**
 * The built-in account stores (decision 0561): one in memory for tests, examples and development, and one in a
 * SQLite database. Apps with their own user table write an {@link AccountStore} or replace single handlers.
 */
import type { Database } from "bun:sqlite";
import type { AccountStore, AccountUser, MaybePromise, NewUser, TokenKind, TokenRecord } from "./types";

/**
 * A user to start a memory store with. `password` is hashed on first use; a real app never keeps one in code.
 *
 * @example
 * ```ts
 * const seed: SeedUser = { id: "1", email: "ada@example.com", name: "Ada", password: "demo-password", verified: true };
 * ```
 */
export interface SeedUser {
  readonly id?: string;
  readonly email: string;
  readonly name: string;
  readonly password?: string;
  readonly verified?: boolean;
  readonly data?: Readonly<Record<string, unknown>>;
}

/**
 * Normalises an address the way every store compares them: trimmed and lower case.
 *
 * @example
 * ```ts
 * normalizeEmail(" Ada@Example.com "); // "ada@example.com"
 * ```
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const tokenKey = (kind: TokenKind, hash: string) => `${kind}:${hash}`;

/**
 * A new account as every store writes it: normalised address, first auth version, created now.
 *
 * @example
 * ```ts
 * const user = newUser({ email: "Ada@example.com", name: "Ada", passwordHash: null }, crypto.randomUUID());
 * ```
 */
export function newUser(input: NewUser, id: string): AccountUser {
  return {
    id,
    email: normalizeEmail(input.email),
    name: input.name,
    passwordHash: input.passwordHash,
    emailVerifiedAt: input.emailVerifiedAt ?? null,
    authVersion: 1,
    createdAt: Date.now(),
    data: input.data ?? {},
  };
}

/**
 * An {@link AccountStore} in a `Map`: lost on restart and not shared between processes. For tests, examples and
 * development; use `sqliteAccountStore` or your own store in production.
 *
 * @example
 * ```ts
 * import { memoryAccountStore } from "whippet-lang/accounts";
 *
 * export default defineConfig({ accounts: { store: memoryAccountStore() } });
 * ```
 */
export function memoryAccountStore(options: { readonly users?: readonly SeedUser[] } = {}): AccountStore {
  const users = new Map<string, AccountUser>();
  const tokens = new Map<string, TokenRecord>();
  let next = 1;
  // Seeds are hashed once, before the first call answers.
  let seeded: Promise<void> | null = null;
  const ready = (): Promise<void> =>
    (seeded ??= (async () => {
      for (const seed of options.users ?? []) {
        const passwordHash = seed.password === undefined ? null : await Bun.password.hash(seed.password);
        const user = newUser(
          {
            email: seed.email,
            name: seed.name,
            passwordHash,
            emailVerifiedAt: seed.verified === true ? Date.now() : null,
            ...(seed.data === undefined ? {} : { data: seed.data }),
          },
          seed.id ?? String(next++),
        );
        users.set(user.id, user);
      }
    })());
  const byEmail = (email: string) => [...users.values()].find((user) => user.email === normalizeEmail(email)) ?? null;

  return {
    async findUserById(id) {
      await ready();
      return users.get(id) ?? null;
    },
    async findUserByEmail(email) {
      await ready();
      return byEmail(email);
    },
    async createUser(input) {
      await ready();
      if (byEmail(input.email) !== null) return null;
      let id = String(next++);
      while (users.has(id)) id = String(next++);
      const user = newUser(input, id);
      users.set(id, user);
      return user;
    },
    async updateUser(id, patch) {
      await ready();
      const user = users.get(id);
      if (user === undefined) return null;
      if (patch.email !== undefined) {
        const other = byEmail(patch.email);
        if (other !== null && other.id !== id) return null;
      }
      const updated: AccountUser = {
        ...user,
        ...patch,
        ...(patch.email === undefined ? {} : { email: normalizeEmail(patch.email) }),
      };
      users.set(id, updated);
      return updated;
    },
    async deleteUser(id) {
      await ready();
      users.delete(id);
      for (const [key, token] of tokens) if (token.userId === id) tokens.delete(key);
    },
    saveToken(token) {
      tokens.set(tokenKey(token.kind, token.hash), token);
    },
    findToken(kind, hash) {
      return tokens.get(tokenKey(kind, hash)) ?? null;
    },
    updateToken(kind, hash, patch) {
      const token = tokens.get(tokenKey(kind, hash));
      if (token !== undefined) tokens.set(tokenKey(kind, hash), { ...token, ...patch });
    },
    deleteToken(kind, hash) {
      tokens.delete(tokenKey(kind, hash));
    },
    deleteTokens(userId, kind) {
      for (const [key, token] of tokens) if (token.userId === userId && token.kind === kind) tokens.delete(key);
    },
    listTokens(userId, kind) {
      return [...tokens.values()].filter((token) => token.userId === userId && token.kind === kind);
    },
  };
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string | null;
  email_verified_at: number | null;
  auth_version: number;
  created_at: number;
  data: string;
}

interface TokenRow {
  kind: string;
  hash: string;
  user_id: string;
  expires_at: number | null;
  created_at: number;
  last_used_at: number | null;
  name: string | null;
  scopes: string;
  data: string;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS whippet_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT,
  email_verified_at INTEGER,
  auth_version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS whippet_tokens (
  kind TEXT NOT NULL,
  hash TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES whippet_users(id) ON DELETE CASCADE,
  expires_at INTEGER,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  name TEXT,
  scopes TEXT NOT NULL DEFAULT '[]',
  data TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (kind, hash)
);
CREATE INDEX IF NOT EXISTS whippet_tokens_user ON whippet_tokens (user_id, kind);
`;

/**
 * Whether a stored kind is one this version knows; rows of unknown kinds are skipped.
 *
 * @example
 * ```ts
 * isKind("api"); // true
 * ```
 */
export const isKind = (kind: string): kind is TokenKind =>
  ["reset", "verify", "email-change", "remember", "api", "magic", "code", "identity"].includes(kind);

function userOf(row: UserRow | null): AccountUser | null {
  if (row === null) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.password_hash,
    emailVerifiedAt: row.email_verified_at,
    authVersion: row.auth_version,
    createdAt: row.created_at,
    // Written by this store as JSON objects only.
    data: JSON.parse(row.data) as Record<string, unknown>,
  };
}

function tokenOf(row: TokenRow | null): TokenRecord | null {
  if (row === null || !isKind(row.kind)) return null;
  return {
    kind: row.kind,
    hash: row.hash,
    userId: row.user_id,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    name: row.name,
    // Both written by this store as JSON: an array of strings and an object of strings and numbers.
    scopes: JSON.parse(row.scopes) as string[],
    data: JSON.parse(row.data) as Record<string, string | number>,
  };
}

/**
 * An {@link AccountStore} in SQLite: pass the database from `defineDatabase` or a `bun:sqlite` `Database`. It
 * creates the `whippet_users` and `whippet_tokens` tables on first use when they are missing.
 *
 * @example
 * ```ts
 * import { sqliteAccountStore } from "whippet-lang/accounts";
 * import db from "./app/db";
 *
 * export default defineConfig({ accounts: { store: sqliteAccountStore(db) } });
 * ```
 */
export function sqliteAccountStore(db: Database | { readonly sqlite: Database }): AccountStore {
  let ready: Database | null = null;
  const open = (): Database => {
    if (ready !== null) return ready;
    const sqlite = "sqlite" in db ? db.sqlite : db;
    sqlite.run("PRAGMA foreign_keys = ON");
    for (const statement of SCHEMA.split(";").filter((part) => part.trim() !== "")) sqlite.run(statement);
    ready = sqlite;
    return sqlite;
  };
  const get = (sql: string, ...params: (string | number | null)[]): unknown =>
    open()
      .query(sql)
      .get(...params) ?? null;
  // bun:sqlite types rows as unknown; the columns are this store's own tables'.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names its row type.
  const row = <Row>(sql: string, ...params: (string | number | null)[]) => get(sql, ...params) as Row | null;
  const run = (sql: string, ...params: (string | number | null)[]): number =>
    open()
      .query(sql)
      .run(...params).changes;
  const findUserById = (id: string) => userOf(row<UserRow>("SELECT * FROM whippet_users WHERE id = ?", id));
  const unique = <T>(fn: () => T): T | null => {
    try {
      return fn();
    } catch (error) {
      if (error instanceof Error && error.message.includes("UNIQUE")) return null;
      throw error;
    }
  };

  const store: AccountStore = {
    findUserById,
    findUserByEmail: (email) =>
      userOf(row<UserRow>("SELECT * FROM whippet_users WHERE email = ?", normalizeEmail(email))),
    createUser(input) {
      const user = newUser(input, crypto.randomUUID());
      return unique(() => {
        run(
          "INSERT INTO whippet_users (id, email, name, password_hash, email_verified_at, auth_version, created_at, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          user.id,
          user.email,
          user.name,
          user.passwordHash,
          user.emailVerifiedAt,
          user.authVersion,
          user.createdAt,
          JSON.stringify(user.data),
        );
        return user;
      });
    },
    updateUser(id, patch) {
      const user = findUserById(id);
      if (user === null) return null;
      const next = { ...user, ...patch, email: normalizeEmail(patch.email ?? user.email) };
      return unique(() => {
        run(
          "UPDATE whippet_users SET email = ?, name = ?, password_hash = ?, email_verified_at = ?, auth_version = ?, data = ? WHERE id = ?",
          next.email,
          next.name,
          next.passwordHash,
          next.emailVerifiedAt,
          next.authVersion,
          JSON.stringify(next.data),
          id,
        );
        return next;
      });
    },
    deleteUser(id) {
      run("DELETE FROM whippet_tokens WHERE user_id = ?", id);
      run("DELETE FROM whippet_users WHERE id = ?", id);
    },
    saveToken(token) {
      run(
        "INSERT OR REPLACE INTO whippet_tokens (kind, hash, user_id, expires_at, created_at, last_used_at, name, scopes, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        token.kind,
        token.hash,
        token.userId,
        token.expiresAt,
        token.createdAt,
        token.lastUsedAt,
        token.name,
        JSON.stringify(token.scopes),
        JSON.stringify(token.data),
      );
    },
    findToken: (kind, hash) =>
      tokenOf(row<TokenRow>("SELECT * FROM whippet_tokens WHERE kind = ? AND hash = ?", kind, hash)),
    updateToken(kind, hash, patch) {
      const token = tokenOf(row<TokenRow>("SELECT * FROM whippet_tokens WHERE kind = ? AND hash = ?", kind, hash));
      if (token === null) return;
      run(
        "UPDATE whippet_tokens SET last_used_at = ?, data = ? WHERE kind = ? AND hash = ?",
        patch.lastUsedAt ?? token.lastUsedAt,
        JSON.stringify(patch.data ?? token.data),
        kind,
        hash,
      );
    },
    deleteToken(kind, hash) {
      run("DELETE FROM whippet_tokens WHERE kind = ? AND hash = ?", kind, hash);
    },
    deleteTokens(userId, kind) {
      run("DELETE FROM whippet_tokens WHERE user_id = ? AND kind = ?", userId, kind);
    },
    listTokens(userId, kind): MaybePromise<readonly TokenRecord[]> {
      const rows = open()
        .query("SELECT * FROM whippet_tokens WHERE user_id = ? AND kind = ? ORDER BY created_at")
        // Rows of this store's own table.
        .all(userId, kind) as TokenRow[];
      return rows.flatMap((row) => {
        const token = tokenOf(row);
        return token === null ? [] : [token];
      });
    },
  };
  return store;
}
