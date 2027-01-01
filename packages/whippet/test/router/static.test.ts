/**
 * `public/` never serves anything outside its directory (decision 0113): traversal in every spelling, hidden
 * files, Windows path tricks and symbolic links that point out.
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { safeSegments, staticFiles } from "../../src/router/static";

const PUBLIC = join(import.meta.dir, "fixtures/public");
const serve = staticFiles(PUBLIC);

/** Serves a raw request target; `new Request` would normalise `..` in the URL before it reaches the handler. */
async function fetchRaw(target: string, method = "GET"): Promise<Response | null> {
  const request = new Request("http://localhost/", { method });
  // Bun's Request keeps the URL as given when it is replaced through a proxy object.
  const raw = new Proxy(request, {
    get: (object, key): unknown => (key === "url" ? `http://localhost${target}` : Reflect.get(object, key)),
  });
  return serve(raw);
}

describe("safeSegments", () => {
  test("decodes plain names", () => {
    expect(safeSegments("/img/logo%20big.png")).toEqual(["img", "logo big.png"]);
    expect(safeSegments("/robots.txt")).toEqual(["robots.txt"]);
  });

  test("refuses anything that could leave the directory or name a hidden file", () => {
    for (const path of [
      "/",
      "/../secret.txt",
      "/%2e%2e/secret.txt",
      "/..%2fsecret.txt",
      "/..%5csecret.txt",
      "/img/..",
      "/.env",
      "/%2eenv",
      "/.hidden/key.txt",
      "/img//logo.svg",
      "/img/",
      "/C:%5cWindows",
      "/robots.txt%00.png",
      "/robots.txt.",
      "/robots.txt%20",
      "/robots.txt::$DATA",
      "/%E0%A4%A",
    ]) {
      expect([path, safeSegments(path)]).toEqual([path, null]);
    }
  });
});

describe("staticFiles", () => {
  test("serves a file with its type, for GET and HEAD", async () => {
    const response = await fetchRaw("/robots.txt");
    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toStartWith("text/plain");
    expect(await response?.text()).toBe("User-agent: *\n");
    expect((await fetchRaw("/img/logo.svg", "HEAD"))?.status).toBe(200);
  });

  test("names a missing folder instead of failing with ENOENT (decision 0875)", () => {
    const missing = join(tmpdir(), "whippet-no-such-public");
    expect(() => staticFiles(missing)).toThrow(
      `whippet: public: the folder ${missing} does not exist. Create it, or leave out the \`public\` option.`,
    );
  });

  test("ignores other methods, directories and missing files", async () => {
    expect(await fetchRaw("/robots.txt", "POST")).toBeNull();
    expect(await fetchRaw("/img")).toBeNull();
    expect(await fetchRaw("/missing.txt")).toBeNull();
  });

  test("never reaches outside the directory or into hidden files", async () => {
    for (const target of [
      "/../secret.txt",
      "/%2e%2e/secret.txt",
      "/..%2fsecret.txt",
      "/..%5csecret.txt",
      "/img/../../secret.txt",
      "/.env",
      "/.hidden/key.txt",
      "/%2e%2e%2f%2e%2e%2fsecret.txt",
    ]) {
      expect([target, await fetchRaw(target)]).toEqual([target, null]);
    }
  });

  test("does not follow a symbolic link out of the directory", async () => {
    const base = mkdtempSync(join(tmpdir(), "whippet-static-"));
    mkdirSync(join(base, "public"));
    writeFileSync(join(base, "outside.txt"), "outside");
    writeFileSync(join(base, "public", "inside.txt"), "inside");
    try {
      symlinkSync(join(base, "outside.txt"), join(base, "public", "link.txt"));
    } catch {
      // Windows needs developer mode or admin rights for symbolic links; nothing to test without one.
      return;
    }
    const linked = staticFiles(join(base, "public"));
    expect(await linked(new Request("http://localhost/link.txt"))).toBeNull();
    expect(await (await linked(new Request("http://localhost/inside.txt")))?.text()).toBe("inside");
  });

  test("a missing directory stops startup", () => {
    expect(() => staticFiles(join(PUBLIC, "nope"))).toThrow();
  });
});
