import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEMPLATES } from "../src/args";
import { generate, GenerateError, NAME_PLACEHOLDER, packageName, randomSecret } from "../src/generate";

const scratch = mkdtempSync(join(tmpdir(), "create-whippet-unit-"));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});
const WHIPPET = join(import.meta.dir, "..", "..", "whippet");

const read = (...path: string[]) => readFileSync(join(...path), "utf8");

interface PackageJson {
  name: string;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
}
// Our own template files, parsed in a test.
const packageJson = (root: string) => JSON.parse(read(root, "package.json")) as PackageJson;

describe.each(TEMPLATES)("the %s template", (template) => {
  const target = join(scratch, `My ${template} Site`);
  const { name, files } = generate({ target, template, tailwind: false, secret: "s".repeat(44) });

  test("is copied with the project name filled in everywhere", () => {
    expect(name).toBe(`my-${template}-site`);
    expect(files).toContain("app/pages/_layout.whip");
    expect(files).toContain("whippet.config.ts");
    for (const file of files) expect(read(target, file)).not.toContain(NAME_PLACEHOLDER);
    expect(read(target, "README.md")).toStartWith(`# ${name}\n`);
    expect(read(target, "README.md")).toContain("experiment");
  });

  test("gets .env with the secret, which .gitignore covers", () => {
    expect(read(target, ".env")).toBe(`WHIPPET_SECRET=${"s".repeat(44)}\n`);
    expect(files).toContain(".gitignore");
    expect(files).not.toContain("_gitignore");
    expect(read(target, ".gitignore").split("\n")).toContain(".env");
  });

  test("keeps LF line endings in git, so Git for Windows does not warn about every file", () => {
    expect(read(target, ".gitattributes")).toBe("* text=auto eol=lf\n");
  });

  test("depends on the registry version of whippet-lang, without Tailwind", () => {
    const pkg = packageJson(target);
    expect(pkg.name).toBe(name);
    expect(pkg.dependencies["whippet-lang"]).toBe("0.0.0");
    expect(pkg.dependencies.tailwindcss).toBeUndefined();
    expect(pkg.scripts).toMatchObject({ dev: "whippet dev", start: "whippet start", check: "whippet check" });
    expect(read(target, "whippet.config.ts")).toContain("tailwind: false,");
  });

  test("--tailwind and --local change package.json and the config", () => {
    const linked = join(scratch, `${template}-tw`);
    generate({ target: linked, template, tailwind: true, local: WHIPPET });
    const pkg = packageJson(linked);
    expect(pkg.dependencies["whippet-lang"]).toBe(`file:${WHIPPET.replaceAll("\\", "/")}`);
    expect(Object.keys(pkg.dependencies)).toEqual([
      "@tailwindcss/postcss",
      "elysia",
      "postcss",
      "tailwindcss",
      "whippet-lang",
    ]);
    expect(read(linked, "whippet.config.ts")).toContain("tailwind: true,");
    expect(read(linked, ".env")).toMatch(/^WHIPPET_SECRET=[A-Za-z0-9+/]{43}=\n$/);
  });
});

describe("generate refuses", () => {
  test("a folder that is not empty, or a file", () => {
    const full = join(scratch, "full");
    mkdirSync(full);
    writeFileSync(join(full, "notes.txt"), "mine");
    expect(() => generate({ target: full, template: "minimal", tailwind: false })).toThrow(GenerateError);
    expect(() => generate({ target: join(full, "notes.txt"), template: "minimal", tailwind: false })).toThrow(
      "is a file",
    );
    expect(read(full, "notes.txt")).toBe("mine");
  });

  test("a --local path that is not whippet-lang", () => {
    expect(() =>
      generate({ target: join(scratch, "x"), template: "minimal", tailwind: false, local: scratch }),
    ).toThrow("no whippet-lang package there");
  });

  test("but accepts an empty folder, or one holding only .git", () => {
    const empty = join(scratch, "empty");
    mkdirSync(join(empty, ".git"), { recursive: true });
    expect(generate({ target: empty, template: "minimal", tailwind: false }).name).toBe("empty");
  });
});

describe("helpers", () => {
  test.each([
    ["My App!", "my-app"],
    ["blog_2027", "blog_2027"],
    ["...", "whippet-app"],
    ["_private.site.", "private.site"],
    ['{x}"<y>', "x-y"],
  ])("packageName(%p) is %p", (folder, name) => {
    expect(packageName(folder)).toBe(name);
  });

  test("randomSecret gives 32 fresh bytes", () => {
    const secret = randomSecret();
    expect(Buffer.from(secret, "base64")).toHaveLength(32);
    expect(randomSecret()).not.toBe(secret);
  });
});
