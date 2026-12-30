/**
 * The signed snapshot of a live component (decisions 0170 and 0180): `base64url(JSON) + "." + base64url(HMAC)`.
 *
 * The HMAC covers the encoded payload exactly as sent, so nothing is parsed before the signature is checked.
 * Snapshots are signed, not encrypted: anyone holding one can decode and read it.
 */
import { sign, verify, type Keyring } from "../server/keys";

/**
 * The decoded payload. Short field names keep the snapshot small, since it travels with every action.
 *
 * @example
 * ```ts
 * const snapshot: Snapshot = {
 *   c: "views/Todos", i: "q3b2...", b: "build-1", p: {}, s: { draft: "" }, u: "guest", t: 1767052800, x: 1767060000,
 * };
 * ```
 */
export interface Snapshot {
  /** Component id: the project-relative path without extension. */
  readonly c: string;
  /** Instance id, random per first render, kept across actions. */
  readonly i: string;
  /** Build id of the server that rendered it. */
  readonly b: string;
  /** Props of the first render. */
  readonly p: Readonly<Record<string, unknown>>;
  /** State after the last render. */
  readonly s: Readonly<Record<string, unknown>>;
  /** Identity of the user it was rendered for. */
  readonly u: string;
  /** Issued at, in seconds since the epoch. */
  readonly t: number;
  /** Expires at, in seconds since the epoch. */
  readonly x: number;
}

/**
 * Encodes and signs a snapshot with the primary `snapshot` key.
 *
 * @example
 * ```ts
 * const token = await encodeSnapshot(await hmacKeys(secret, "snapshot"), snapshot);
 * ```
 */
export async function encodeSnapshot(keys: Keyring, snapshot: Snapshot): Promise<string> {
  const payload = Buffer.from(JSON.stringify(snapshot), "utf8").toString("base64url");
  return `${payload}.${await sign(keys, payload)}`;
}

/**
 * Verifies a snapshot's signature with every key of the ring (constant time, through WebCrypto) and decodes it.
 * Returns `null` for anything that is not a well-formed snapshot signed by one of the keys. Expiry and build id
 * are checked by the caller, in the brief's order.
 *
 * @example
 * ```ts
 * const snapshot = await decodeSnapshot(keys, body.snapshot);
 * if (snapshot === null) return refuse(400, "Invalid snapshot.");
 * ```
 */
export async function decodeSnapshot(keys: Keyring, token: unknown): Promise<Snapshot | null> {
  if (typeof token !== "string") return null;
  const dot = token.lastIndexOf(".");
  const payload = token.slice(0, dot);
  if (dot < 1 || !/^[\w-]+$/.test(payload)) return null;
  if (!(await verify(keys, payload, token.slice(dot + 1)))) return null;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null; // Only reachable if the key signed something that is not JSON, which this module never does.
  }
  return isSnapshot(value) ? value : null;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function isSnapshot(value: unknown): value is Snapshot {
  if (!isRecord(value)) return false;
  const { c, i, b, p, s, u, t, x } = value;
  return (
    typeof c === "string" &&
    typeof i === "string" &&
    typeof b === "string" &&
    isRecord(p) &&
    isRecord(s) &&
    typeof u === "string" &&
    typeof t === "number" &&
    typeof x === "number"
  );
}

/**
 * A new instance id: 16 random bytes as base64url.
 *
 * @example
 * ```ts
 * instanceId(); // "Xq0v3...", 22 characters
 * ```
 */
export function instanceId(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
}

/**
 * Seconds since the epoch, the unit of {@link Snapshot.t} and {@link Snapshot.x}.
 *
 * @example
 * ```ts
 * const expired = snapshot.x <= nowSeconds();
 * ```
 */
export function nowSeconds(now: number = Date.now()): number {
  return Math.floor(now / 1000);
}
