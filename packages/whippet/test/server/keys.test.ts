import { describe, expect, spyOn, test } from "bun:test";
import { aesKeys, checkSecret, hmacKeys, sign, verify } from "../../src/server/keys";

const A = "a".repeat(32);
const B = "b".repeat(32);

describe("checkSecret", () => {
  test("returns the keys in order", () => {
    expect(checkSecret(A)).toEqual([A]);
    expect(checkSecret([A, B])).toEqual([A, B]);
  });

  test("refuses short, empty and non-string keys", () => {
    expect(() => checkSecret("short")).toThrow("secret is 5 bytes; use at least 32");
    // An unset WHIPPET_SECRET is the usual cause, and PowerShell has no openssl (decision 0875).
    expect(() => checkSecret("")).toThrow("whippet: secret is empty. Is WHIPPET_SECRET set? Put it in .env");
    expect(() => checkSecret("")).toThrow("bun -e");
    expect(() => checkSecret([])).toThrow("at least one key");
    // Simulates a plain-JavaScript caller passing a number.
    expect(() => checkSecret([A, 1 as unknown as string])).toThrow("secret[1] must be a string");
  });
});

describe("sign and verify", () => {
  test("a tag verifies for the same data and key", async () => {
    const keys = await hmacKeys(A, "snapshot");
    const tag = await sign(keys, "payload");
    expect(tag).toMatch(/^[\w-]{43}$/);
    expect(await verify(keys, "payload", tag)).toBe(true);
    expect(await verify(keys, new TextEncoder().encode("payload"), tag)).toBe(true);
  });

  test("changed data, a changed tag or a malformed tag fail", async () => {
    const keys = await hmacKeys(A, "snapshot");
    const tag = await sign(keys, "payload");
    expect(await verify(keys, "payload!", tag)).toBe(false);
    const flipped = (tag.startsWith("A") ? "B" : "A") + tag.slice(1);
    expect(await verify(keys, "payload", flipped)).toBe(false);
    expect(await verify(keys, "payload", "")).toBe(false);
    expect(await verify(keys, "payload", tag + "A")).toBe(false);
    expect(await verify(keys, "payload", "!".repeat(43))).toBe(false);
  });

  test("a different secret does not verify", async () => {
    const tag = await sign(await hmacKeys(A, "snapshot"), "payload");
    expect(await verify(await hmacKeys(B, "snapshot"), "payload", tag)).toBe(false);
  });

  test("purposes have separate keys", async () => {
    const tag = await sign(await hmacKeys(A, "snapshot"), "payload");
    expect(await verify(await hmacKeys(A, "csrf"), "payload", tag)).toBe(false);
    expect(await verify(await hmacKeys(A, "session"), "payload", tag)).toBe(false);
  });

  test("rotation: the first key signs, every key verifies", async () => {
    const old = await sign(await hmacKeys(B, "snapshot"), "payload");
    const rotated = await hmacKeys([A, B], "snapshot");
    expect(await verify(rotated, "payload", old)).toBe(true);
    const fresh = await sign(rotated, "payload");
    expect(await verify(await hmacKeys(A, "snapshot"), "payload", fresh)).toBe(true);
    expect(await verify(await hmacKeys(B, "snapshot"), "payload", fresh)).toBe(false);
  });

  test("tags are compared with WebCrypto's constant-time verify, not string equality", async () => {
    const keys = await hmacKeys([A, B], "snapshot");
    const tag = await sign(keys, "payload");
    const spy = spyOn(crypto.subtle, "verify");
    try {
      expect(await verify(keys, "other", tag)).toBe(false);
      expect(spy).toHaveBeenCalledTimes(2);
      expect(spy.mock.calls[0]?.[0]).toBe("HMAC");
    } finally {
      spy.mockRestore();
    }
  });

  test("derived keys cannot be exported", async () => {
    const keys = await hmacKeys(A, "snapshot");
    expect(keys.primary.extractable).toBe(false);
    expect((await aesKeys(A, "session")).primary.algorithm.name).toBe("AES-GCM");
  });
});
