/**
 * The newsletter list with double opt-in: signing up stores a pending address and emails a link; only opening
 * the link confirms it, so nobody can subscribe someone else. Kept in storage under `newsletter:`, which the
 * config mounts on SQLite so the list survives restarts.
 */
import { storage } from "whippet-lang/storage";

/** How long a confirmation link works. */
export const LINK_MAX_AGE = "2d";

/** One address on the list. */
export interface Subscriber {
  readonly email: string;
  readonly locale: string;
  readonly status: "pending" | "confirmed";
  readonly since: string;
}

const list = () => storage("newsletter");

/** A stable key for an address: lower case, so `Ada@x` and `ada@x` are one subscriber. */
const key = (email: string): string => `subscribers:${encodeURIComponent(email.trim().toLowerCase())}`;

/**
 * Adds `email` as pending and returns the token of its confirmation link, or `null` when it is already
 * confirmed (the visitor sees the same "check your inbox" either way, so the form does not reveal who is
 * subscribed).
 *
 * @example
 * ```ts
 * const token = await subscribe("ada@example.com", "en");
 * ```
 */
export async function subscribe(email: string, locale: string): Promise<string | null> {
  const found = await list().get<Subscriber>(key(email));
  if (found?.status === "confirmed") return null;
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");
  await list().set(key(email), { email: email.trim(), locale, status: "pending", since: new Date().toISOString() });
  await list().set(`tokens:${token}`, email.trim().toLowerCase(), { maxAge: LINK_MAX_AGE });
  return token;
}

/**
 * Confirms the address of `token` and returns it, or `null` for an unknown or expired token. A token works once.
 *
 * @example
 * ```ts
 * await confirm(token); // "ada@example.com"
 * ```
 */
export async function confirm(token: string): Promise<Subscriber | null> {
  if (!/^[\w-]{20,64}$/.test(token)) return null;
  const email = await list().get<string>(`tokens:${token}`);
  if (email === null) return null;
  await list().remove(`tokens:${token}`);
  const found = await list().get<Subscriber>(key(email));
  if (found === null) return null;
  const confirmed: Subscriber = { ...found, status: "confirmed", since: new Date().toISOString() };
  await list().set(key(email), confirmed);
  return confirmed;
}

/** The subscriber with `email`, for tests and the console. */
export async function subscriber(email: string): Promise<Subscriber | null> {
  return list().get<Subscriber>(key(email));
}
