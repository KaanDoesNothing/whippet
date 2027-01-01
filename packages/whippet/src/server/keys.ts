/**
 * Keys derived from the plugin's `secret`, one set per purpose (decision 0100).
 *
 * The secret is never used directly. HKDF-SHA-256 turns each configured key into one key per purpose, with the
 * purpose in the HKDF `info`, so a snapshot signature can never pass as a session or CSRF value. With an array
 * of secrets, the first one signs and encrypts and every one verifies and decrypts, which is how keys rotate.
 */

/** Snapshot and session keys are HMAC-SHA-256 and AES-256 keys; fewer than 32 bytes is weaker than either. */
const MIN_SECRET_BYTES = 32;
/** A fixed salt: the secrets are already high-entropy, and the salt only separates Whippet from other users. */
const SALT = new TextEncoder().encode("whippet-lang/keys");

/**
 * What a key is for. Each purpose has its own HKDF label, so its keys never verify another purpose's data.
 *
 * @example
 * ```ts
 * const purpose: KeyPurpose = "session";
 * ```
 */
export type KeyPurpose = "snapshot" | "session" | "csrf" | "form" | "upload";

/**
 * The keys of one purpose: `primary` signs or encrypts, `all` (primary first) verify or decrypt.
 *
 * @example
 * ```ts
 * const ring: Keyring = await hmacKeys(["new key ...", "old key ..."], "snapshot");
 * ring.all.length; // 2
 * ```
 */
export interface Keyring {
  readonly primary: CryptoKey;
  readonly all: readonly CryptoKey[];
}

/**
 * Checks the `secret` option and returns it as a list, primary first. Every key must be a string of at least
 * 32 UTF-8 bytes and the list must not be empty; anything else throws, so the server does not start.
 *
 * @example
 * ```ts
 * checkSecret(Bun.env.WHIPPET_SECRET ?? ""); // throws when shorter than 32 bytes
 * checkSecret([newKey, oldKey]); // [newKey, oldKey]
 * ```
 */
export function checkSecret(secret: string | readonly string[]): readonly string[] {
  const keys: readonly unknown[] = typeof secret === "string" ? [secret] : secret;
  if (keys.length === 0) throw new Error("whippet: secret: give at least one key.");
  return keys.map((key, index) => {
    const label = typeof secret === "string" ? "secret" : `secret[${index.toString()}]`;
    if (typeof key !== "string") throw new TypeError(`whippet: secret: ${label} must be a string.`);
    const bytes = new TextEncoder().encode(key).byteLength;
    // A plain Windows terminal has no openssl; `bun -e` works wherever Bun does.
    const example =
      "for example the output of `openssl rand -hex 32` or " +
      '`bun -e "console.log(crypto.getRandomValues(new Uint8Array(32)).toHex())"`';
    if (bytes === 0) {
      // Almost always an unset variable: the config reads `Bun.env.WHIPPET_SECRET ?? ""`.
      throw new Error(
        `whippet: ${label} is empty. Is WHIPPET_SECRET set? Put it in .env (Bun reads it) or in the environment: ` +
          `at least ${MIN_SECRET_BYTES.toString()} random bytes, ${example}.`,
      );
    }
    if (bytes < MIN_SECRET_BYTES) {
      throw new Error(
        `whippet: ${label} is ${bytes.toString()} bytes; use at least ${MIN_SECRET_BYTES.toString()}, ${example}.`,
      );
    }
    return key;
  });
}

async function derive(
  secret: string,
  purpose: KeyPurpose,
  algorithm: HmacImportParams | AesKeyAlgorithm,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "HKDF", false, ["deriveKey"]);
  const info = new TextEncoder().encode(`whippet-lang ${purpose} v1`);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: SALT, info },
    material,
    algorithm,
    false,
    usages,
  );
}

async function ring(keys: Promise<CryptoKey>[]): Promise<Keyring> {
  const all = await Promise.all(keys);
  const [primary] = all;
  // checkSecret guarantees at least one key; this only satisfies the index check.
  if (!primary) throw new Error("whippet: secret: give at least one key.");
  return { primary, all };
}

/**
 * Derives HMAC-SHA-256 keys for `purpose` from every secret. Use with {@link sign} and {@link verify}.
 *
 * @example
 * ```ts
 * const keys = await hmacKeys(Bun.env.WHIPPET_SECRET ?? "", "snapshot");
 * const tag = await sign(keys, payload);
 * ```
 */
export function hmacKeys(secret: string | readonly string[], purpose: KeyPurpose): Promise<Keyring> {
  const algorithm: HmacImportParams = { name: "HMAC", hash: "SHA-256", length: 256 };
  return ring(checkSecret(secret).map((key) => derive(key, purpose, algorithm, ["sign", "verify"])));
}

/**
 * Derives AES-256-GCM keys for `purpose` from every secret. The session cookie store uses them.
 *
 * @example
 * ```ts
 * const keys = await aesKeys(Bun.env.WHIPPET_SECRET ?? "", "session");
 * ```
 */
export function aesKeys(secret: string | readonly string[], purpose: KeyPurpose): Promise<Keyring> {
  const algorithm: AesKeyAlgorithm = { name: "AES-GCM", length: 256 };
  return ring(checkSecret(secret).map((key) => derive(key, purpose, algorithm, ["encrypt", "decrypt"])));
}

const encode = (data: string | Uint8Array): Uint8Array<ArrayBuffer> =>
  typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);

/**
 * Signs `data` with the primary key and returns the HMAC-SHA-256 tag as base64url (43 characters).
 *
 * @example
 * ```ts
 * const tag = await sign(keys, JSON.stringify(snapshot));
 * ```
 */
export async function sign(keys: Keyring, data: string | Uint8Array): Promise<string> {
  const tag = await crypto.subtle.sign("HMAC", keys.primary, encode(data));
  return Buffer.from(tag).toString("base64url");
}

/**
 * Tells whether `tag` is a valid signature of `data` under any key of the ring, so tags made with a rotated-out
 * key keep verifying until that key is removed. The comparison is WebCrypto's `verify`, which runs in constant
 * time; a tag that is not base64url of the right length fails without throwing.
 *
 * @example
 * ```ts
 * if (!(await verify(keys, body.snapshot, body.signature))) return new Response(null, { status: 400 });
 * ```
 */
export async function verify(keys: Keyring, data: string | Uint8Array, tag: string): Promise<boolean> {
  if (!/^[\w-]{43}$/.test(tag)) return false;
  const bytes = new Uint8Array(Buffer.from(tag, "base64url"));
  // 43 characters hold 258 bits for a 256-bit tag, so the last character has 2 unused bits and 4 spellings. Only the
  // canonical one is accepted, so a tag can serve as a unique id (a replay cache key, a log entry). This compares
  // the tag with its own re-encoding, which reveals nothing about the key (decision 0201).
  if (Buffer.from(bytes).toString("base64url") !== tag) return false;
  const message = encode(data);
  for (const key of keys.all) {
    // crypto.subtle.verify compares the HMAC in constant time; never compare tags with `===`.
    if (await crypto.subtle.verify("HMAC", key, bytes, message)) return true;
  }
  return false;
}
