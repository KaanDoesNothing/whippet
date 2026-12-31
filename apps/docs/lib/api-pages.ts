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
 * The public entry points of `whippet-lang`, in the order of its `exports` map.
 *
 * @example
 * apiEntries()[1]?.specifier; // "whippet-lang/elysia"
 */
export function apiEntries(): ApiEntry[] {
  const manifest: unknown = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
  const exports: unknown = typeof manifest === "object" && manifest !== null ? Reflect.get(manifest, "exports") : null;
  if (typeof exports !== "object" || exports === null) throw new Error("whippet-lang has no exports map");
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
