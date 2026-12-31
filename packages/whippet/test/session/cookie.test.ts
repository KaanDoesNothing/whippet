import { describe, expect, test } from "bun:test";
import type { Session } from "../../src/index";
import { aesKeys } from "../../src/server/keys";
import { MAX_COOKIE_BYTES, open, seal } from "../../src/session/cookie";
import { parseDuration } from "../../src/session/duration";

const A = "a".repeat(32);
const B = "b".repeat(32);
// Tests store arbitrary JSON objects; the application's Session interface is empty in this program.
const data = (value: object) => value as Session;
const payload = { id: "id-1", data: data({ userId: 7, role: "admin" }), expiresAt: 1_000 };

describe("parseDuration", () => {
  test("reads numbers as seconds and unit strings", () => {
    expect(parseDuration(90, "x")).toBe(90);
    expect(parseDuration("30s", "x")).toBe(30);
    expect(parseDuration("15m", "x")).toBe(900);
    expect(parseDuration("8h", "x")).toBe(28_800);
    expect(parseDuration("7d", "x")).toBe(604_800);
    expect(parseDuration("2w", "x")).toBe(1_209_600);
  });

  test("refuses zero, negative, fractional and unknown values with the option name", () => {
    for (const value of [0, -1, 1.5, Number.NaN, "0h", "8", "8 h", "8y", "", "h"]) {
      expect(() => parseDuration(value, "session.maxAge")).toThrow("session.maxAge:");
    }
  });
});

describe("seal and open", () => {
  test("round-trips the payload", async () => {
    const keys = await aesKeys(A, "session");
    const value = await seal(keys, "s", payload);
    expect(value).toMatch(/^v1\.[\w-]+$/);
    expect(await open(keys, value)).toEqual({ payload, rotated: false });
  });

  test("the data is encrypted, not just encoded", async () => {
    const value = await seal(await aesKeys(A, "session"), "s", payload);
    const bytes = Buffer.from(value.slice(3), "base64url").toString("latin1");
    expect(bytes).not.toContain("admin");
    expect(bytes).not.toContain("userId");
  });

  test("the same payload seals differently every time (random IV)", async () => {
    const keys = await aesKeys(A, "session");
    expect(await seal(keys, "s", payload)).not.toBe(await seal(keys, "s", payload));
  });

  test("every tampered byte is rejected", async () => {
    const keys = await aesKeys(A, "session");
    const value = await seal(keys, "s", payload);
    const bytes = Buffer.from(value.slice(3), "base64url");
    for (let index = 0; index < bytes.length; index += 1) {
      const copy = Buffer.from(bytes);
      copy[index] = (copy[index] ?? 0) ^ 1;
      expect(await open(keys, "v1." + copy.toString("base64url"))).toBeNull();
    }
  });

  test("malformed values are rejected", async () => {
    const keys = await aesKeys(A, "session");
    for (const value of ["", "v1.", "v2.abc", "v1.short", "v1.***", "{}", "v1." + "A".repeat(20)]) {
      expect(await open(keys, value)).toBeNull();
    }
  });

  test("a value from another secret, or from another purpose's key, is rejected", async () => {
    const value = await seal(await aesKeys(A, "session"), "s", payload);
    expect(await open(await aesKeys(B, "session"), value)).toBeNull();
    expect(await open(await aesKeys(A, "csrf"), value)).toBeNull();
  });

  test("rotation: old keys still open, and say so", async () => {
    const old = await seal(await aesKeys(B, "session"), "s", payload);
    const rotated = await aesKeys([A, B], "session");
    expect(await open(rotated, old)).toEqual({ payload, rotated: true });
    expect(await open(rotated, await seal(rotated, "s", payload))).toEqual({ payload, rotated: false });
  });

  test("refuses a cookie over 4096 bytes with a clear message", async () => {
    const keys = await aesKeys(A, "session");
    const big = { ...payload, data: data({ blob: "x".repeat(MAX_COOKIE_BYTES) }) };
    await expect(seal(keys, "s", big)).rejects.toThrow(/over the browser limit of 4096.*sqliteSessionStore/);
    const fits = { ...payload, data: data({ blob: "x".repeat(2000) }) };
    expect(await seal(keys, "s", fits)).toStartWith("v1.");
  });

  test("decrypted values with an unexpected shape are rejected", async () => {
    const keys = await aesKeys(A, "session");
    const forge = async (plain: string) => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const additionalData = new TextEncoder().encode("whippet-lang session cookie v1");
      const sealed = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData },
        keys.primary,
        new TextEncoder().encode(plain),
      );
      return "v1." + Buffer.concat([iv, new Uint8Array(sealed)]).toString("base64url");
    };
    expect(await open(keys, await forge("not json"))).toBeNull();
    expect(await open(keys, await forge("null"))).toBeNull();
    expect(await open(keys, await forge(`{"i":1,"d":{},"e":1}`))).toBeNull();
    expect(await open(keys, await forge(`{"i":"x","d":null,"e":1}`))).toBeNull();
    expect(await open(keys, await forge(`{"i":"x","d":{},"e":"1"}`))).toBeNull();
    expect(await open(keys, await forge(`{"i":"x","d":{},"e":1}`))).toEqual({
      payload: { id: "x", data: data({}), expiresAt: 1 },
      rotated: false,
    });
  });
});
