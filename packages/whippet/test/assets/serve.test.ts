/**
 * Serving imported assets (decisions 0371 and 0373): only names the loader recorded or the build wrote, never
 * another file; immutable in production, revalidated in development; resized copies made once; SVG sandboxed.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assetModule } from "../../src/assets/loader";
import { ASSETS_DIR, variantFileName } from "../../src/assets/names";
import { createAssetServer, IMMUTABLE } from "../../src/assets/serve";
import { cachedVariant, resizeImage, writeAssets } from "../../src/assets/variants";
import type { AssetGraph } from "../../src/assets/value";

const FIXTURES = join(import.meta.dir, "fixtures");
const root = mkdtempSync(join(tmpdir(), "whippet-assets-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// The sources live in the temp root next to a file that no module imports.
for (const name of ["photo.jpg", "logo.svg", "dot.png"]) copyFileSync(join(FIXTURES, name), join(root, name));
writeFileSync(join(root, "secret.txt"), "never served");
const graph: AssetGraph = new Map();
const names: Record<string, string> = {};
for (const file of ["photo.jpg", "logo.svg", "dot.png"]) {
  const code = await assetModule(join(root, file), graph);
  names[file] = /"([\w-]+\.[a-f0-9]{16}\.\w+)"/.exec(code)?.[1] ?? "";
}
const photo = names["photo.jpg"] ?? "";
const logo = names["logo.svg"] ?? "";

const get = (path: string, init: RequestInit = {}) => new Request(`http://localhost${path}`, init);
const dev = createAssetServer({ root, production: false, path: "/_whippet", graph });

describe("assetModule", () => {
  test("records the file and generates the value call", async () => {
    expect(graph.get(photo)).toEqual({ source: join(root, "photo.jpg"), type: "image/jpeg", widths: [320, 640, 960] });
    expect(graph.get(logo)).toEqual({ source: join(root, "logo.svg"), type: "image/svg+xml", widths: [] });
    const code = await assetModule(join(root, "photo.jpg"), graph);
    expect(code).toContain(`export default imageAsset("${photo}", "image/jpeg", 1000, 500, [320,640,960]);`);
  });

  test("fonts and icons are hashed but not measured", async () => {
    writeFileSync(join(root, "inter.woff2"), "wOF2 not really");
    const own: AssetGraph = new Map();
    const code = await assetModule(join(root, "inter.woff2"), own);
    expect(code).toMatch(/export default asset\("inter\.[a-f0-9]{16}\.woff2", "font\/woff2"\);/);
    expect([...own.values()]).toEqual([{ source: join(root, "inter.woff2"), type: "font/woff2", widths: [] }]);
  });
});

describe("development", () => {
  test("serves a recorded file with revalidation and nosniff", async () => {
    const response = await dev(get(`/_whippet/assets/${photo}`));
    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toBe("image/jpeg");
    expect(response?.headers.get("cache-control")).toBe("no-cache");
    expect(response?.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response?.headers.get("content-security-policy")).toBeNull();
    expect(new Uint8Array(await response!.arrayBuffer())).toEqual(await Bun.file(join(root, "photo.jpg")).bytes());
  });

  test("answers HEAD and a conditional request", async () => {
    const head = await dev(get(`/_whippet/assets/${photo}`, { method: "HEAD" }));
    expect(head?.status).toBe(200);
    const etag = head?.headers.get("etag") ?? "";
    const again = await dev(get(`/_whippet/assets/${photo}`, { headers: { "if-none-match": etag } }));
    expect(again?.status).toBe(304);
  });

  test("an SVG gets a sandbox policy, so opening it on its own runs no script", async () => {
    const response = await dev(get(`/_whippet/assets/${logo}`));
    expect(response?.headers.get("content-type")).toBe("image/svg+xml");
    expect(response?.headers.get("content-security-policy")).toBe("sandbox");
  });

  test("makes a resized copy once, keeps it in .whippet/assets and serves it", async () => {
    const name = variantFileName(photo, 640);
    const [first, second] = await Promise.all([
      dev(get(`/_whippet/assets/${name}`)),
      dev(get(`/_whippet/assets/${name}`)),
    ]);
    expect(first?.status).toBe(200);
    expect(second?.status).toBe(200);
    const bytes = new Uint8Array(await first!.arrayBuffer());
    expect(await new Bun.Image(bytes).metadata()).toEqual({ width: 640, height: 320, format: "jpeg" });
    expect(existsSync(join(root, ".whippet", "assets", name))).toBe(true);
    const record = graph.get(photo)!;
    expect(await cachedVariant(join(root, ".whippet", "assets"), photo, record, 640)).toBe(
      join(root, ".whippet", "assets", name),
    );
  });

  test("refuses widths that are not on the image's ladder", async () => {
    expect(await dev(get(`/_whippet/assets/${variantFileName(photo, 1280)}`))).toBeNull();
    expect(await dev(get(`/_whippet/assets/${variantFileName(photo, 641)}`))).toBeNull();
    expect(await dev(get(`/_whippet/assets/${variantFileName(logo, 320)}`))).toBeNull();
  });

  test("never answers for other files, other paths or other methods", async () => {
    const hash = photo.split(".")[1] ?? "";
    for (const path of [
      "/_whippet/assets/secret.txt",
      `/_whippet/assets/secret.${hash}.txt`,
      `/_whippet/assets/../photo.jpg`,
      `/_whippet/assets/..%2fsecret.txt`,
      `/_whippet/assets/%2e%2e%2f${photo}`,
      `/_whippet/assets/sub/${photo}`,
      `/_whippet/assets/${photo}/`,
      `/_whippet/assets/${photo.replace(hash, "0123456789abcdef")}`,
      `/_whippet/assets/`,
      `/_whippet/asset/${photo}`,
      `/other/assets/${photo}`,
      `/${photo}`,
    ]) {
      expect(await dev(get(path))).toBeNull();
    }
    expect(await dev(get(`/_whippet/assets/${photo}`, { method: "POST" }))).toBeNull();
  });

  test("a recorded file that disappeared is not found", async () => {
    copyFileSync(join(root, "dot.png"), join(root, "gone.png"));
    const own: AssetGraph = new Map();
    const code = await assetModule(join(root, "gone.png"), own);
    const name = /"(gone\.[a-f0-9]{16}\.png)"/.exec(code)?.[1] ?? "";
    rmSync(join(root, "gone.png"));
    const serve = createAssetServer({ root, production: false, path: "/_whippet", graph: own });
    expect(await serve(get(`/_whippet/assets/${name}`))).toBeNull();
  });
});

describe("resizeImage", () => {
  test("keeps the format of PNG and WebP sources", async () => {
    const source = await Bun.file(join(root, "photo.jpg")).bytes();
    for (const [extension, type, format] of [
      ["png", "image/png", "png"],
      ["webp", "image/webp", "webp"],
    ] as const) {
      const path = join(root, `photo.${extension}`);
      await Bun.write(path, await new Bun.Image(source)[format]().bytes());
      const resized = await resizeImage({ source: path, type, widths: [320] }, 320);
      expect(await new Bun.Image(resized).metadata()).toEqual({ width: 320, height: 160, format });
    }
  });
});

describe("production", () => {
  const built = mkdtempSync(join(tmpdir(), "whippet-assets-built-"));
  afterAll(() => {
    rmSync(built, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  test("writeAssets copies every file and its resized copies under their served names", async () => {
    const dir = join(built, ...ASSETS_DIR.split("/"));
    expect(await writeAssets(graph, dir)).toBe(6);
    for (const name of [
      photo,
      logo,
      names["dot.png"] ?? "",
      ...[320, 640, 960].map((w) => variantFileName(photo, w)),
    ]) {
      expect(existsSync(join(dir, name))).toBe(true);
    }
    const resized = await Bun.file(join(dir, variantFileName(photo, 320))).bytes();
    expect(await new Bun.Image(resized).metadata()).toMatchObject({ width: 320, height: 160 });
    expect(await writeAssets(new Map(), join(built, "empty"))).toBe(0);
    expect(existsSync(join(built, "empty"))).toBe(false);
  });

  test("serves the build output with immutable caching, without the loader's record", async () => {
    const serve = createAssetServer({ root: built, production: true, path: "/app/", graph: new Map() });
    const response = await serve(get(`/app/assets/${logo}`));
    expect(response?.status).toBe(200);
    expect(response?.headers.get("cache-control")).toBe(IMMUTABLE);
    expect(response?.headers.get("content-security-policy")).toBe("sandbox");
    expect(response?.headers.get("content-type")).toStartWith("image/svg+xml");
    expect((await serve(get(`/app/assets/${variantFileName(photo, 960)}`)))?.status).toBe(200);
    expect(await serve(get(`/app/assets/${variantFileName(photo, 1280)}`))).toBeNull();
  });

  test("without a build it falls back to the record, still immutable", async () => {
    const serve = createAssetServer({ root, production: true, path: "/_whippet", graph });
    const response = await serve(get(`/_whippet/assets/${photo}`));
    expect(response?.headers.get("cache-control")).toBe(IMMUTABLE);
  });

  test("a link in the build output is not followed", async () => {
    const dir = join(built, "linked", ...ASSETS_DIR.split("/"));
    mkdirSync(dir, { recursive: true });
    try {
      const { symlinkSync } = await import("node:fs");
      symlinkSync(join(root, "secret.txt"), join(dir, logo));
    } catch {
      // Windows without developer mode cannot create links; nothing to check there.
      return;
    }
    const serve = createAssetServer({
      root: join(built, "linked"),
      production: true,
      path: "/_whippet",
      graph: new Map(),
    });
    expect(await serve(get(`/_whippet/assets/${logo}`))).toBeNull();
  });
});
