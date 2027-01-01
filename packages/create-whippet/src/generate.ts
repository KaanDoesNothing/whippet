/**
 * Writes a new project from `templates/<name>`: copies the files, fills in the project name, writes `.env` with a
 * fresh secret and adjusts `package.json` for Tailwind and local development (decisions 0221 to 0223).
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { TemplateName } from "./args";

/** Where the templates live: real files, linted, type-checked and tested in place (decision 0221). */
export const TEMPLATES_DIR = join(import.meta.dir, "..", "templates");

/** Replaced by the project name in every text file of a template. */
export const NAME_PLACEHOLDER = "%APP_NAME%";

/** The Tailwind packages `--tailwind` adds, matching the optional peer dependencies of whippet-lang. */
export const TAILWIND_DEPENDENCIES: Readonly<Record<string, string>> = {
  "@tailwindcss/postcss": "^4.3.5",
  postcss: "^8.5.35",
  tailwindcss: "^4.3.5",
};

/** Folders and files of a template folder that are never copied: what checking the template in place leaves. */
const SKIPPED = new Set(["node_modules", "dist", ".dist-build", ".whippet", ".env"]);

/** Files that hold text, and so may contain the name placeholder. */
const TEXT_FILE = /\.(?:whip|md|ts|json|css|txt|html)$|^_gitignore$|^\.env\.example$/;

/** What to generate. */
export interface GenerateOptions {
  /** The project folder. It must not exist, or be empty. */
  readonly target: string;
  readonly template: TemplateName;
  readonly tailwind: boolean;
  /** A local `packages/whippet`, depended on as `file:<absolute path>` instead of the registry version. */
  readonly local?: string;
  /** The secret to write into `.env`; a fresh random one by default. Tests pass a fixed one. */
  readonly secret?: string;
}

/** What {@link generate} did. */
export interface Generated {
  /** The project's package name, derived from the folder name. */
  readonly name: string;
  /** Every file written, relative to the target, with forward slashes, sorted. */
  readonly files: readonly string[];
}

/** Raised for problems the user can fix (a folder that is not empty, a wrong `--local` path). */
export class GenerateError extends Error {
  override readonly name = "GenerateError";
}

/**
 * A valid npm package name from a folder name: lower case, with anything outside `a-z 0-9 - . _ ~` replaced by a
 * hyphen and no leading dot or underscore. The result is also safe to put into a template's text, a string literal
 * or an HTML attribute, because it contains none of `" ' < > { } \`.
 *
 * @example
 * ```ts
 * packageName("My App!"); // "my-app"
 * packageName("..."); // "whippet-app"
 * ```
 */
export function packageName(folder: string): string {
  const name = folder
    .toLowerCase()
    .replace(/[^a-z0-9\-._~]+/g, "-")
    .replace(/^[-._~]+|[-._~]+$/g, "")
    .slice(0, 214);
  return name === "" ? "whippet-app" : name;
}

/**
 * 32 random bytes, base64: the `WHIPPET_SECRET` written into `.env`.
 *
 * @example
 * ```ts
 * randomSecret().length; // 44
 * ```
 */
export function randomSecret(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
}

/** Whether `path` can receive a new project: missing, or an empty folder (a `.git` folder alone is fine). */
function checkTarget(path: string): void {
  if (!existsSync(path)) return;
  if (!statSync(path).isDirectory()) throw new GenerateError(`${path} is a file, not a folder.`);
  const entries = readdirSync(path).filter((entry) => entry !== ".git");
  if (entries.length > 0) {
    throw new GenerateError(`${path} is not empty. Choose a new folder name, or empty this one first.`);
  }
}

/** Template file name to project file name: `_gitignore` becomes `.gitignore` (npm drops `.gitignore` files). */
function outputName(entry: string): string {
  return entry === "_gitignore" ? ".gitignore" : entry;
}

function copyTree(from: string, to: string, name: string, written: string[], prefix = ""): void {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from).sort()) {
    if (SKIPPED.has(entry) || entry.includes(".sqlite")) continue;
    const source = join(from, entry);
    const out = outputName(entry);
    if (statSync(source).isDirectory()) {
      copyTree(source, join(to, out), name, written, `${prefix}${out}/`);
    } else if (TEXT_FILE.test(entry)) {
      writeFileSync(join(to, out), readFileSync(source, "utf8").replaceAll(NAME_PLACEHOLDER, name));
      written.push(prefix + out);
    } else {
      copyFileSync(source, join(to, out));
      written.push(prefix + out);
    }
  }
}

interface PackageJson {
  name?: string;
  dependencies?: Record<string, string>;
  [key: string]: unknown;
}

function updatePackageJson(path: string, name: string, options: GenerateOptions): void {
  // The file comes from our own template, whose shape the tests check.
  const pkg = JSON.parse(readFileSync(path, "utf8")) as PackageJson;
  pkg.name = name;
  const dependencies = { ...pkg.dependencies };
  if (options.local !== undefined)
    dependencies["whippet-lang"] = `file:${resolve(options.local).replaceAll("\\", "/")}`;
  if (options.tailwind) Object.assign(dependencies, TAILWIND_DEPENDENCIES);
  pkg.dependencies = Object.fromEntries(Object.entries(dependencies).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
}

/** Turns on `tailwind` in the config. Every template has exactly one `tailwind: false,` line for this. */
function enableTailwind(path: string): void {
  const source = readFileSync(path, "utf8");
  const parts = source.split("tailwind: false,");
  if (parts.length !== 2) throw new Error(`${path} must contain "tailwind: false," exactly once.`);
  writeFileSync(path, parts.join("tailwind: true,"));
}

function checkLocal(local: string): void {
  const pkg = join(local, "package.json");
  const isWhippet = existsSync(pkg) && /"name":\s*"whippet-lang"/.test(readFileSync(pkg, "utf8"));
  if (!isWhippet) {
    throw new GenerateError(`--local ${local}: no whippet-lang package there. Point it at packages/whippet.`);
  }
}

/**
 * Writes a project into `options.target`, which must be missing or empty. Does not install or run anything.
 *
 * @example
 * ```ts
 * const { name, files } = generate({ target: "my-app", template: "minimal", tailwind: false });
 * // name: "my-app"; files: [".env", ".env.example", ".gitignore", "README.md", "app/pages/_layout.whip", ...]
 * ```
 */
export function generate(options: GenerateOptions): Generated {
  const target = resolve(options.target);
  checkTarget(target);
  if (options.local !== undefined) checkLocal(resolve(options.local));
  const name = packageName(basename(target));
  const written: string[] = [];
  copyTree(join(TEMPLATES_DIR, options.template), target, name, written);
  updatePackageJson(join(target, "package.json"), name, options);
  if (options.tailwind) enableTailwind(join(target, "whippet.config.ts"));
  // Bun loads .env into Bun.env for `bun run` and `whippet`; .gitignore keeps it out of the repository.
  writeFileSync(join(target, ".env"), `WHIPPET_SECRET=${options.secret ?? randomSecret()}\n`, { mode: 0o600 });
  written.push(".env");
  // Git for Windows converts line endings by default and warns once per file on the first commit; the project
  // keeps LF everywhere instead, like the repository it comes from.
  writeFileSync(join(target, ".gitattributes"), "* text=auto eol=lf\n");
  written.push(".gitattributes");
  return { name, files: written.sort() };
}
