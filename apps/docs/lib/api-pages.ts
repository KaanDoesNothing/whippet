/**
 * The API reference's pages: one per public entry point of `whippet-lang`, read from the package's `exports` map, so
 * a new entry point gets a page and a sidebar link without a change here (decision 0333). Only the list is read here;
 * the contents come from `lib/api-docs.ts`, which needs the TypeScript compiler and runs while pages prerender.
 */
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { REPO_ROOT } from "./paths";

/** One entry point and its page. */
export interface ApiEntry {
  /** What an application imports, such as `whippet-lang/elysia`. */
  readonly specifier: string;
  /** The page's last path segment, such as `elysia`; the root entry is `whippet-lang`. */
  readonly slug: string;
  /** The entry file, absolute. */
  readonly file: string;
  /** The entry file relative to the repository root, for "Edit this page". */
  readonly source: string;
}

const PACKAGE = join(REPO_ROOT, "packages/whippet");

/**
 * `whippet-lang/runtime` is left out: generated code imports it, applications never do (decision 0003).
 * `whippet-lang/register` has no exports; it registers the loader as a side effect.
 */
const INTERNAL = new Set(["./runtime", "./register"]);

/**
 * The other published packages whose entry point is code an application imports. `vscode-whippet` exports only its
 * grammar files and `create-whippet` is a command (documented on the CLI page), so they have no page here.
 */
const COMPANION_PACKAGES = ["eslint-plugin-whippet", "prettier-plugin-whippet", "whippet-lang-oauth"] as const;

/** The `exports` map of a package of this repository. */
function exportsOf(directory: string): object {
  const manifest: unknown = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
  const exports: unknown = typeof manifest === "object" && manifest !== null ? Reflect.get(manifest, "exports") : null;
  if (typeof exports !== "object" || exports === null) throw new Error(`${directory} has no exports map`);
  return exports;
}

/** The `.` entry of each companion package: its page is named after the package. */
function companionEntries(): ApiEntry[] {
  return COMPANION_PACKAGES.map((name): ApiEntry => {
    const directory = join(REPO_ROOT, "packages", name);
    const target: unknown = Reflect.get(exportsOf(directory), ".");
    if (typeof target !== "string") throw new Error(`${name} has no "." entry in its exports map`);
    const file = join(directory, target);
    return { specifier: name, slug: name, file, source: relative(REPO_ROOT, file).replaceAll("\\", "/") };
  });
}

/**
 * The public entry points of `whippet-lang`, in the order of its `exports` map, then the companion packages
 * (`eslint-plugin-whippet`, `prettier-plugin-whippet`, `whippet-lang-oauth`).
 *
 * @example
 * apiEntries()[1]?.specifier; // "whippet-lang/elysia"
 */
export function apiEntries(): ApiEntry[] {
  return [...whippetEntries(), ...companionEntries()];
}

/** The entry points of `whippet-lang` itself. */
function whippetEntries(): ApiEntry[] {
  const exports = exportsOf(PACKAGE);
  return Object.entries(exports).flatMap(([key, target]): ApiEntry[] => {
    // A pattern (`./ui/*.whip`, decision 0520) maps files, not one module; their docs are the UI components pages.
    if (INTERNAL.has(key) || key.includes("*") || typeof target !== "string") return [];
    const slug = key === "." ? "whippet-lang" : key.slice(2);
    const file = join(PACKAGE, target);
    const specifier = key === "." ? "whippet-lang" : `whippet-lang/${slug}`;
    return [{ specifier, slug, file, source: relative(REPO_ROOT, file).replaceAll("\\", "/") }];
  });
}

/** The URL of an entry point's page. */
export const apiPath = (slug: string) => `/reference/api/${slug}`;
