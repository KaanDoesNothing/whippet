/**
 * `whippet-lang/forms` without a server (decisions 0450 to 0455): coercion of form strings, messages, kept values,
 * the refused-post cookie, file checks by magic bytes, safe names, storage keys and serving.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { t } from "elysia";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configureForms } from "../../src/forms/config";
import { inFormScope } from "../../src/forms/flash";
import { defineForm, diskUploads, FORM_ERROR, serveUpload, upload } from "../../src/forms/index";
import { issueToken, readToken, REFUSED } from "../../src/forms/live-upload";
import { defaultMessage, messageFor } from "../../src/forms/messages";
import { allowedType, safeFileName, sniff } from "../../src/forms/sniff";
import { checkKey, isInside, s3Uploads } from "../../src/forms/storage";
import { formatSize, parseSize } from "../../src/server/size";
import type { ResolvedContext } from "../../src/session/types";

const SECRET = "test-only-secret-of-at-least-32-bytes";
const dir = mkdtempSync(join(tmpdir(), "whippet-forms-"));
const storage = diskUploads(join(dir, "uploads"));
const ctx = (user: string) => ({ user }) as unknown as ResolvedContext; // only `identity` below reads it
const identity = (context: ResolvedContext) => String(Reflect.get(context, "user"));

beforeAll(() => {
  configureForms({
    secret: SECRET,
    production: false,
    identity,
    root: dir,
    publicDir: null,
    uploads: { storage, maxFileSize: "1kb", maxRequestSize: "4kb", types: ["image/png", "image/jpeg", "text/plain"] },
  });
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const form = (entries: Record<string, string | Blob | string[]>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(entries)) {
    for (const item of Array.isArray(value) ? value : [value]) data.append(name, item);
  }
  return data;
};

const contact = defineForm(
  t.Object({
    name: t.String({ minLength: 1, maxLength: 5 }),
    email: t.String({ format: "email", maxLength: 254 }),
    age: t.Optional(t.Integer({ minimum: 18 })),
    topic: t.UnionEnum(["sales", "help"]),
    news: t.Boolean(),
    terms: t.Literal(true),
    tags: t.Array(t.String(), { maxItems: 2 }),
    password: t.Optional(t.String()),
  }),
  { name: "contact", messages: { name: { maxLength: "Short names only." } } },
);

describe("parse", () => {
  test("coerces strings and accepts a valid post", async () => {
    const result = await contact.parse(
      form({ name: "Ada", email: "ada@example.com", age: "36", topic: "help", terms: "on", tags: ["a", "b"] }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toEqual({
        name: "Ada",
        email: "ada@example.com",
        age: 36,
        topic: "help",
        news: false,
        terms: true,
        tags: ["a", "b"],
      });
    }
  });

  test("gives one message per field, from the options or the defaults", async () => {
    const result = await contact.parse(
      new URLSearchParams([
        ["name", "Ada Lovelace"],
        ["email", "nope"],
        ["age", "twelve"],
        ["topic", "spam"],
        ["tags", "a"],
        ["tags", "b"],
        ["tags", "c"],
        ["password", "hunter2"],
      ]),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual({
      name: "Short names only.",
      email: "Enter an email address like ada@example.com.",
      age: "Enter a whole number.",
      topic: "Choose one of the options.",
      terms: "This field is required.",
      tags: "Choose at most 2.",
    });
    // What was typed comes back, except the password.
    expect(result.values).toEqual({
      name: "Ada Lovelace",
      email: "nope",
      age: "twelve",
      topic: "spam",
      tags: ["a", "b", "c"],
    });
  });

  test("an empty optional field is left out; an empty required one is required", async () => {
    const result = await contact.parse({ name: "", email: "a@b.co", age: "", topic: "help", terms: true, tags: [] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toEqual({ name: "This field is required." });
  });

  test("takes live state as it is, numbers and booleans included", async () => {
    const result = await contact.parse({
      name: "Ada",
      email: "a@b.co",
      age: 17,
      topic: "sales",
      terms: true,
      tags: [],
    });
    expect(!result.ok && result.errors).toEqual({ age: "Enter a number of at least 18." });
  });

  test("reads a request, and refuses one larger than maxRequestSize", async () => {
    const body = new URLSearchParams({ name: "Ada", email: "a@b.co", topic: "help", terms: "on" });
    const request = new Request("http://x/", { method: "POST", body });
    expect((await contact.parse(request)).ok).toBe(true);
    const big = new Request("http://x/", { method: "POST", body: new URLSearchParams({ name: "x".repeat(5000) }) });
    const result = await contact.parse(big);
    expect(!result.ok && Object.keys(result.errors)).toEqual([FORM_ERROR]);
    await expect(contact.parse(new Request("http://x/", { method: "POST", body: "{}" }))).rejects.toThrow(
      "not a form post",
    );
  });

  test("refuses a schema that is not an object, and a bad name", () => {
    expect(() => defineForm(t.String() as never)).toThrow("t.Object");
    expect(() => defineForm(t.Object({}), { name: "a b" })).toThrow("letters");
  });
});

describe("messages", () => {
  test("covers every kind", () => {
    const kinds = [
      ["minLength", 1, "Use at least 1 character."],
      ["maxItems", 3, "Choose at most 3."],
      ["minItems", 1, "Choose at least 1."],
      ["maximum", 9, "Enter a number of at most 9."],
      ["number", 0, "Enter a number."],
      ["pattern", 0, "Enter a value in the expected format."],
      ["invalid", 0, "Check this value."],
      ["fileSize", 2048, "Choose a file smaller than 2 KB."],
    ] as const;
    for (const [kind, limit, text] of kinds) expect(defaultMessage({ field: "x", kind, limit })).toBe(text);
    expect(defaultMessage({ field: "x", kind: "format", detail: "uri" })).toContain("https://");
    expect(defaultMessage({ field: "x", kind: "fileType", detail: "PNG" })).toBe("Choose a file of type PNG.");
  });

  test("functions and the * entry, for translations", () => {
    const messages = { "*": { required: (issue: { field: string }) => `${issue.field}?` }, email: "Mail!" };
    expect(messageFor(messages, { field: "name", kind: "required" })).toBe("name?");
    expect(messageFor(messages, { field: "email", kind: "format" })).toBe("Mail!");
  });

  test("ranges with exclusive bounds", async () => {
    const range = defineForm(
      t.Object({ n: t.Number({ exclusiveMinimum: 0, exclusiveMaximum: 10 }), s: t.String({ pattern: "^a" }) }),
    );
    const low = await range.parse({ n: "0", s: "b" });
    expect(!low.ok && low.errors).toEqual({
      n: "Enter a number of at least 0.",
      s: "Enter a value in the expected format.",
    });
    const high = await range.parse({ n: "10", s: "a" });
    expect(!high.ok && high.errors).toEqual({ n: "Enter a number of at most 10." });
  });
});

describe("refused posts without JavaScript", () => {
  test("retry answers 303 with an encrypted cookie that the page reads once", async () => {
    const result = await contact.parse(form({ name: "Ada Lovelace", email: "x", password: "secret" }));
    const response = await contact.retry(result, "/contact?x=1", { email: "Taken." });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/contact?x=1");
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("Path=/contact;");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).not.toContain("Ada");
    const value = cookie.split(";")[0] ?? "";

    const headers = new Headers();
    const request = new Request("http://x/contact", { headers: { cookie: value } });
    const shown = await inFormScope(request, headers, () => contact.submitted());
    expect(shown.errors.email).toBe("Taken.");
    expect(shown.values).toEqual({ name: "Ada Lovelace", email: "x" });
    expect(headers.get("set-cookie")).toContain("Max-Age=0");

    // Another form of the page, a tampered cookie, and no page render see nothing.
    const other = defineForm(t.Object({ q: t.String() }), { name: "search" });
    expect(await inFormScope(request, new Headers(), () => other.submitted())).toEqual({ values: {}, errors: {} });
    const forged = new Request("http://x/contact", { headers: { cookie: `${value.slice(0, -2)}AA` } });
    expect(await inFormScope(forged, new Headers(), () => contact.submitted())).toEqual({ values: {}, errors: {} });
    expect(await contact.submitted()).toEqual({ values: {}, errors: {} });
  });

  test("drops long values to keep the cookie small, and refuses other sites", async () => {
    const big = await contact.retry({ values: { name: "x".repeat(5000), email: "a@b.co" } }, "/c");
    const cookie = big.headers.get("set-cookie") ?? "";
    expect(cookie.length).toBeLessThan(4096);
    const shown = await inFormScope(
      new Request("http://x/c", { headers: { cookie: cookie.split(";")[0] ?? "" } }),
      new Headers(),
      () => contact.submitted(),
    );
    expect(shown.values).toEqual({ email: "a@b.co" });
    await expect(contact.retry({ values: {} }, "https://evil.example/")).rejects.toThrow("path on this site");
    await expect(contact.retry({ values: {} }, "//evil.example/")).rejects.toThrow("path on this site");
  });
});

describe("files", () => {
  test("sniffs types from bytes, not names", () => {
    expect(sniff(PNG)).toBe("image/png");
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniff(new TextEncoder().encode("GIF89a"))).toBe("image/gif");
    expect(sniff(new TextEncoder().encode("RIFF0000WEBP"))).toBe("image/webp");
    expect(sniff(new TextEncoder().encode("RIFF0000WAVE"))).toBe("audio/wav");
    expect(sniff(new TextEncoder().encode("0000ftypavif"))).toBe("image/avif");
    expect(sniff(new TextEncoder().encode("0000ftypisom"))).toBe("video/mp4");
    expect(sniff(new TextEncoder().encode("%PDF-1.7"))).toBe("application/pdf");
    expect(sniff(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe("application/zip");
    expect(sniff(new TextEncoder().encode("ID3"))).toBe("audio/mpeg");
    expect(sniff(new TextEncoder().encode("OggS"))).toBe("audio/ogg");
    expect(sniff(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]))).toBe("video/webm");
    expect(sniff(new TextEncoder().encode("hello, world"))).toBe("text/plain");
    expect(sniff(new TextEncoder().encode("\uFEFF  <html><script>alert(1)</script>"))).toBeNull();
    expect(sniff(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniff(new Uint8Array([0x00, 0x01]))).toBeNull();
    expect(sniff(new Uint8Array([0xc3, 0x28]))).toBeNull();
    expect(sniff(new Uint8Array())).toBeNull();
    expect(allowedType(new TextEncoder().encode("a,b"), ["text/csv"])).toBe("text/csv");
    expect(allowedType(PNG, ["image/jpeg"])).toBeNull();
  });

  test("makes names safe to show", () => {
    expect(safeFileName("../../etc/passwd", "text/plain")).toBe("passwd.txt");
    expect(safeFileName("C:\\x\\cat.png.exe", "image/png")).toBe("cat.png.png");
    expect(safeFileName("in\u202Egnp.exe", "image/png")).toBe("ingnp.png");
    expect(safeFileName("...", "image/png")).toBe("upload.png");
    expect(safeFileName("CON.txt", "text/plain")).toBe("_CON.txt");
    expect(safeFileName(`${"a".repeat(300)}.jpg`, "image/jpeg")).toHaveLength(100);
  });

  const avatarForm = defineForm(
    t.Object({ avatar: upload({ maxSize: "512b", types: ["image/png"] }), note: t.Optional(upload()) }),
  );

  test("checks size and type, and saves under a random key", async () => {
    const ok = await avatarForm.parse(form({ avatar: new File([PNG], "me.jpg", { type: "image/jpeg" }) }));
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.data.avatar.name).toBe("me.png");
    expect(ok.data.avatar.type).toBe("image/png");
    expect(ok.data.note).toBeUndefined();
    expect((await ok.data.avatar.bytes()).byteLength).toBe(PNG.byteLength);
    const key = await ok.data.avatar.save({ prefix: "avatars/" });
    expect(key).toMatch(/^avatars\/[\w-]{36}\.png$/);
    expect(await storage.read(key)).not.toBeNull();

    const disguised = new File([new TextEncoder().encode("<html><script>")], "cat.png", { type: "image/png" });
    const tooBig = new File([PNG, new Uint8Array(1100)], "big.png", { type: "image/png" });
    const bad = await avatarForm.parse(form({ avatar: disguised, note: tooBig }));
    expect(!bad.ok && bad.errors).toEqual({
      avatar: "Choose a file of type PNG.",
      note: "Choose a file smaller than 1 KB.",
    });
    const empty = await avatarForm.parse(form({ avatar: new File([], "") }));
    expect(!empty.ok && empty.errors).toEqual({ avatar: "This field is required." });
    expect(!empty.ok && empty.values).toEqual({});
    const text = await avatarForm.parse({ avatar: 42 });
    expect(!text.ok && text.errors.avatar).toBe("Check this value.");
  });

  test("a field may only narrow the app's types", async () => {
    const pdf = defineForm(t.Object({ doc: upload({ types: ["application/pdf"] }) }));
    await expect(pdf.parse(form({ doc: new File([PNG], "a.png") }))).rejects.toThrow("uploads.types");
  });

  test("upload tokens are tied to the visitor and moved on save", async () => {
    await storage.write("tmp/t1", PNG, "image/png");
    const token = await issueToken({ key: "tmp/t1", name: "me.png", user: "ada", expires: Date.now() / 1000 + 60 });
    expect(await readToken(token, ctx("bob"))).toBeNull();
    expect(await readToken(`${token}x`, ctx("ada"))).toBeNull();
    expect(await readToken("a.b.c", ctx("ada"))).toBeNull();
    const expired = await issueToken({ key: "tmp/t1", name: "me.png", user: "ada", expires: 1 });
    expect(await readToken(expired, ctx("ada"))).toBeNull();
    await expect(avatarForm.parse({ avatar: token })).rejects.toThrow("pass ctx");

    const stolen = await avatarForm.parse({ avatar: token }, ctx("bob"));
    expect(!stolen.ok && stolen.errors.avatar).toBe("This field is required.");
    const result = await avatarForm.parse({ avatar: token }, ctx("ada"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const key = await result.data.avatar.save();
    expect(await storage.read("tmp/t1")).toBeNull();
    expect(await storage.read(key)).not.toBeNull();
    // The token cannot be used twice: its file has moved.
    const again = await avatarForm.parse({ avatar: token }, ctx("ada"));
    expect(again.ok).toBe(false);
    const refused = await avatarForm.parse({ avatar: REFUSED.fileType, note: REFUSED.fileSize }, ctx("ada"));
    expect(!refused.ok && refused.errors).toEqual({
      avatar: "Choose a file of type PNG.",
      note: "Choose a file smaller than 1 KB.",
    });
  });
});

describe("storage and serving", () => {
  test("s3Uploads writes private objects, reads, moves and deletes", async () => {
    const objects = new Map<string, Blob>();
    const fake = {
      write: (key: string, data: Uint8Array | Blob, options: { acl?: string }) => {
        expect(options.acl).toBe("private");
        objects.set(key, new Blob([data instanceof Blob ? data : new Uint8Array(data)]));
        return Promise.resolve(0);
      },
      file: (key: string) =>
        Object.assign(objects.get(key) ?? new Blob([]), { exists: () => Promise.resolve(objects.has(key)) }),
      delete: (key: string) => {
        objects.delete(key);
        return Promise.resolve();
      },
    };
    // Only the four calls above are used; a real client needs credentials and a bucket.
    const s3 = s3Uploads(fake as unknown as Bun.S3Client);
    await s3.write("a/b.png", PNG, "image/png");
    expect(await s3.read("a/b.png")).not.toBeNull();
    await s3.move("a/b.png", "c/d.png");
    expect(await s3.read("a/b.png")).toBeNull();
    expect(await s3.read("c/d.png")).not.toBeNull();
    await s3.delete("c/d.png");
    expect(objects.size).toBe(0);
    await expect(s3.read("../x")).rejects.toThrow("not a storage key");
  });

  test("keys never leave the directory", async () => {
    expect(() => checkKey("../x")).toThrow("not a storage key");
    expect(() => checkKey("a/../../x")).toThrow();
    expect(() => checkKey("/abs")).toThrow();
    expect(checkKey("a/b.png")).toBe("a/b.png");
    expect(isInside(join(dir, "public/uploads"), join(dir, "public"))).toBe(true);
    expect(isInside(join(dir, "data"), join(dir, "public"))).toBe(false);
    await storage.write("old/a.txt", new TextEncoder().encode("a"), "text/plain");
    await storage.sweep?.("old", -1);
    expect(await storage.read("old/a.txt")).toBeNull();
  });

  test("serves with nosniff, a sandbox and the right disposition", async () => {
    await storage.write("files/a.png", PNG, "image/png");
    await storage.write("files/b.txt", new TextEncoder().encode("hi"), "text/plain");
    const image = await serveUpload("files/a.png", { name: "me ü.png" });
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(image.headers.get("x-content-type-options")).toBe("nosniff");
    expect(image.headers.get("content-security-policy")).toContain("sandbox");
    expect(image.headers.get("content-disposition")).toBe(
      `inline; filename="me _.png"; filename*=UTF-8''me%20%C3%BC.png`,
    );
    const text = await serveUpload("files/b.txt");
    expect(text.headers.get("content-disposition")).toStartWith("attachment;");
    expect(text.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect((await serveUpload("../secret")).status).toBe(404);
    expect((await serveUpload("files/missing.png")).status).toBe(404);
    expect((await serveUpload("files/x.exe")).status).toBe(404);
  });
});

describe("config", () => {
  test("sizes", () => {
    expect(parseSize("8mb", "x")).toBe(8 * 1024 * 1024);
    expect(parseSize("2KB", "x")).toBe(2048);
    expect(parseSize(10, "x")).toBe(10);
    expect(() => parseSize("2 megs", "uploads.maxFileSize")).toThrow("whippet: uploads.maxFileSize:");
    expect(() => parseSize(0, "x")).toThrow();
    expect(formatSize(1536)).toBe("1.5 KB");
    expect(formatSize(3 * 1024 ** 3)).toBe("3 GB");
    expect(formatSize(12)).toBe("12 bytes");
  });

  test("refuses bad uploads options", () => {
    const base = { secret: SECRET, production: false, identity, root: dir, publicDir: null };
    expect(() => configureForms({ ...base, uploads: { types: ["image/svg+xml" as never] } })).toThrow(
      "whippet: uploads.types:",
    );
    expect(() => configureForms({ ...base, uploads: { maxFileSize: "2mb", maxRequestSize: "1mb" } })).toThrow(
      "whippet: uploads.maxFileSize:",
    );
    expect(() => configureForms({ ...base, publicDir: dir, uploads: {} })).toThrow("inside public");
    expect(() => upload({ maxSize: "lots" as never })).toThrow("upload({ maxSize })");
    // Put the test settings back.
    configureForms({
      ...base,
      uploads: { storage, maxFileSize: "1kb", maxRequestSize: "4kb", types: ["image/png", "image/jpeg", "text/plain"] },
    });
  });
});
