/**
 * The account store in Postgres (decision 0896): the same contract and tables as {@link sqliteAccountStore}
 * (`whippet_users`, `whippet_tokens`), through the app's `defineData` object, so every process and machine shares
 * the accounts. The tables are created on first use; they belong to the framework, so there is no migration file.
 */
import { param } from "../data/sql";
import { createOnce, int8, json, postgresOnly, type PostgresDatabase } from "../session/postgres";
import { isKind, newUser, normalizeEmail } from "./store";
import type { AccountStore, AccountUser, TokenKind, TokenRecord } from "./types";

interface UserRow {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly password_hash: string | null;
  readonly email_verified_at: unknown;
  readonly auth_version: number;
  readonly created_at: unknown;
  readonly data: unknown;
}

interface TokenRow {
  readonly kind: string;
  readonly hash: string;
  readonly user_id: string;
  readonly expires_at: unknown;
  readonly created_at: unknown;
  readonly last_used_at: unknown;
  readonly name: string | null;
  readonly scopes: unknown;
  readonly data: unknown;
}

const nullableInt8 = (value: unknown): number | null => (value === null ? null : int8(value));

function userOf(row: UserRow | undefined): AccountUser | null {
  if (row === undefined) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.password_hash,
    emailVerifiedAt: nullableInt8(row.email_verified_at),
    authVersion: row.auth_version,
    createdAt: int8(row.created_at),
    // Written by this store as a JSON object.
    data: json(row.data) as Record<string, unknown>,
  };
}

function tokenOf(row: TokenRow | undefined): TokenRecord | null {
  if (row === undefined || !isKind(row.kind)) return null;
  return {
    kind: row.kind,
    hash: row.hash,
    userId: row.user_id,
    expiresAt: nullableInt8(row.expires_at),
    createdAt: int8(row.created_at),
    lastUsedAt: nullableInt8(row.last_used_at),
    name: row.name,
    // Both written by this store as JSON: an array of strings and an object of strings and numbers.
    scopes: json(row.scopes) as string[],
    data: json(row.data) as Record<string, string | number>,
  };
}

/** Postgres answers a broken unique index with SQLSTATE 23505; Bun puts it on `errno` (or `code`). */
function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  return Reflect.get(error, "errno") === "23505" || Reflect.get(error, "code") === "23505";
}

const jsonb = (value: unknown) => param(JSON.stringify(value), "jsonb");

/**
 * An {@link AccountStore} in Postgres: pass the app's `defineData({ url: "postgres://..." })` object. It creates
 * the `whippet_users` and `whippet_tokens` tables on first use when they are missing, the same tables as
 * `sqliteAccountStore`, with a unique index on the address so a race between two sign-ups has one winner.
 *
 * @example
 * ```ts
 * import { postgresAccountStore } from "whippet-lang/accounts";
 * import db from "./app/db"; // defineData({ url: Bun.env.DATABASE_URL, models })
 *
 * export default defineConfig({ accounts: { store: postgresAccountStore(db) } });
 * ```
 */
export function postgresAccountStore(database: PostgresDatabase): AccountStore {
  const db = postgresOnly(database, "postgresAccountStore(db)");
  const ready = createOnce(db, "whippet_accounts", async (sql) => {
    await sql`CREATE TABLE IF NOT EXISTS whippet_users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT,
      email_verified_at BIGINT,
      auth_version INTEGER NOT NULL DEFAULT 1,
      created_at BIGINT NOT NULL,
      data JSONB NOT NULL DEFAULT '{}'
    )`;
    await sql`CREATE TABLE IF NOT EXISTS whippet_tokens (
      kind TEXT NOT NULL,
      hash TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES whippet_users(id) ON DELETE CASCADE,
      expires_at BIGINT,
      created_at BIGINT NOT NULL,
      last_used_at BIGINT,
      name TEXT,
      scopes JSONB NOT NULL DEFAULT '[]',
      data JSONB NOT NULL DEFAULT '{}',
      PRIMARY KEY (kind, hash)
    )`;
    await sql`CREATE INDEX IF NOT EXISTS whippet_tokens_user ON whippet_tokens (user_id, kind)`;
  });
  /** `db.sql` after the tables exist. */
  const query = async <Row>(strings: TemplateStringsArray, ...values: readonly unknown[]): Promise<Row[]> => {
    await ready();
    return db.sql<Row>(strings, ...values);
  };
  const unique = async <T>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  };
  const findUserById = async (id: string) =>
    userOf((await query<UserRow>`SELECT * FROM whippet_users WHERE id = ${id}`)[0]);
  const findToken = async (kind: TokenKind, hash: string) =>
    tokenOf((await query<TokenRow>`SELECT * FROM whippet_tokens WHERE kind = ${kind} AND hash = ${hash}`)[0]);

  return {
    findUserById,
    findUserByEmail: async (email) =>
      userOf((await query<UserRow>`SELECT * FROM whippet_users WHERE email = ${normalizeEmail(email)}`)[0]),
    async createUser(input) {
      const user = newUser(input, crypto.randomUUID());
      return unique(async () => {
        await query`INSERT INTO whippet_users
          (id, email, name, password_hash, email_verified_at, auth_version, created_at, data)
          VALUES (${user.id}, ${user.email}, ${user.name}, ${user.passwordHash}, ${user.emailVerifiedAt},
            ${user.authVersion}, ${user.createdAt}, ${jsonb(user.data)})`;
        return user;
      });
    },
    async updateUser(id, patch) {
      const user = await findUserById(id);
      if (user === null) return null;
      const next: AccountUser = { ...user, ...patch, email: normalizeEmail(patch.email ?? user.email) };
      return unique(async () => {
        await query`UPDATE whippet_users SET email = ${next.email}, name = ${next.name},
          password_hash = ${next.passwordHash}, email_verified_at = ${next.emailVerifiedAt},
          auth_version = ${next.authVersion}, data = ${jsonb(next.data)} WHERE id = ${id}`;
        return next;
      });
    },
    async deleteUser(id) {
      // The tokens go with the user (ON DELETE CASCADE).
      await query`DELETE FROM whippet_users WHERE id = ${id}`;
    },
    async saveToken(token) {
      await query`INSERT INTO whippet_tokens
        (kind, hash, user_id, expires_at, created_at, last_used_at, name, scopes, data)
        VALUES (${token.kind}, ${token.hash}, ${token.userId}, ${token.expiresAt}, ${token.createdAt},
          ${token.lastUsedAt}, ${token.name}, ${jsonb(token.scopes)}, ${jsonb(token.data)})
        ON CONFLICT (kind, hash) DO UPDATE SET user_id = excluded.user_id, expires_at = excluded.expires_at,
          created_at = excluded.created_at, last_used_at = excluded.last_used_at, name = excluded.name,
          scopes = excluded.scopes, data = excluded.data`;
    },
    findToken,
    async updateToken(kind, hash, patch) {
      const token = await findToken(kind, hash);
      if (token === null) return;
      await query`UPDATE whippet_tokens SET last_used_at = ${patch.lastUsedAt ?? token.lastUsedAt},
        data = ${jsonb(patch.data ?? token.data)} WHERE kind = ${kind} AND hash = ${hash}`;
    },
    async deleteToken(kind, hash) {
      await query`DELETE FROM whippet_tokens WHERE kind = ${kind} AND hash = ${hash}`;
    },
    async deleteTokens(userId, kind) {
      await query`DELETE FROM whippet_tokens WHERE user_id = ${userId} AND kind = ${kind}`;
    },
    async listTokens(userId, kind) {
      const rows = await query<TokenRow>`SELECT * FROM whippet_tokens
        WHERE user_id = ${userId} AND kind = ${kind} ORDER BY created_at`;
      return rows.flatMap((row) => {
        const token = tokenOf(row);
        return token === null ? [] : [token];
      });
    },
  };
}
