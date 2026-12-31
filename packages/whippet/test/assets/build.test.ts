/**
 * Assets in `whippet build` and `whippet build --static` (decisions 0370 to 0372): the hashed files and resized
 * copies land under `_whippet/assets`, SVG is precompressed, the bundle holds no path of the build machine, and a
 * static site serves the files at the URLs its prerendered pages use.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { runBuild } from "../../src/cli/build";
import { runStaticBuild } from "../../src/cli/static";
import { FAKE_FRAMEWORK, removeProject, tempProject } from "../cli/helpers";

const FIXTURES = join(import.meta.dir, "fixtures");
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
});

// Over 1 KB, so the build precompresses it.
const BIG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 32">${'<rect width="1" height="1"/>'.repeat(60)}</svg>\n`;

function project(files: Record<string, string>): string {
  const root = tempProject({ "app/assets/mark.svg": BIG_SVG, ...files });
  roots.push(root);
  mkdirSync(join(root, "app", "assets"), { recursive: true });
  copyFileSync(join(FIXTURES, "photo.jpg"), join(root, "app", "assets", "photo.jpg"));
  return root;
}

const PAGE = `@import mark from "../assets/mark.svg"
@import photo from "../assets/photo.jpg"

img(src={mark.src} alt="Mark" width={mark.width} height={mark.height})
img(src={photo.src} srcset={photo.variants.map((v) => \`\${v.src} \${String(v.width)}w\`).join(", ")} alt="Photo")
`;

describe("whippet build", () => {
  test("writes hashed files, resized copies and precompressed SVG into _whippet/assets", async () => {
    const root = project({ "app/pages/index.whip": PAGE, "whippet.config.ts": "export default {};\n" });
    const log: string[] = [];
    const errors: string[] = [];
    const code = await runBuild({
      root,
      framework: FAKE_FRAMEWORK,
      log: (t) => log.push(t),
      error: (t) => errors.push(t),
    });
    expect(errors).toEqual([]);
    expect(code).toBe(0);
    expect(log.join("\n")).toContain("whippet build: 5 asset files written");
    const files = readdirSync(join(root, "dist", "_whippet", "assets")).sort();
    expect(files.filter((f) => f.startsWith("photo."))).toHaveLength(4);
    expect(files.some((f) => /^photo\.[a-f0-9]{16}\.640w\.jpg$/.test(f))).toBe(true);
    const svg = files.find((f) => /^mark\.[a-f0-9]{16}\.svg$/.test(f));
    expect(svg).toBeDefined();
    expect(files).toContain(`${svg ?? ""}.br`);
    expect(files.some((f) => f.endsWith(".jpg.gz"))).toBe(false);
    // The bundle names the files by hash only; the source folder never reaches the output.
    const bundle = readFileSync(join(root, "dist", "server.js"), "utf8");
    expect(bundle).toContain(svg ?? "");
    expect(bundle).not.toContain(join(root, "app", "assets"));
    expect(bundle).not.toContain(join(root, "app", "assets").replaceAll("\\", "/"));
    // Neither the bundle's comments nor its source map may show where the build ran (decision 0645).
    const map = readFileSync(join(root, "dist", "server.js.map"), "utf8");
    for (const text of [bundle, map]) {
      expect(text).not.toContain(basename(root));
      expect(text).not.toContain(root.replaceAll("\\", "/"));
    }
  }, 60_000);

  test("a template importing an image whose size cannot be read fails the build", async () => {
    const root = project({
      "app/assets/blank.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>",
      "app/pages/index.whip": '@import blank from "../assets/blank.svg"\n\nimg(src={blank.src} alt="")\n',
    });
    const errors: string[] = [];
    const code = await runBuild({
      root,
      framework: FAKE_FRAMEWORK,
      log: () => undefined,
      error: (t) => errors.push(t),
    });
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("has no size. Give its <svg> element a viewBox");
  }, 60_000);
});

describe("whippet build --static", () => {
  test("copies the assets where the prerendered pages link them", async () => {
    const root = project({
      "whippet.config.ts": `export default { secret: "${"s".repeat(32)}" };\n`,
      "app/pages/index.whip": PAGE,
    });
    const errors: string[] = [];
    const code = await runStaticBuild({ root, log: () => undefined, error: (t) => errors.push(t) });
    expect(errors).toEqual([]);
    expect(code).toBe(0);
    const html = readFileSync(join(root, "dist", "public", "index.html"), "utf8");
    const urls = [...html.matchAll(/\/_whippet\/assets\/[\w.-]+/g)].map((m) => m[0]);
    expect(urls.length).toBeGreaterThanOrEqual(5);
    for (const url of urls)
      expect(existsSync(join(root, "dist", "public", ...url.split("/").filter(Boolean)))).toBe(true);
  }, 60_000);
});
