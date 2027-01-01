/**
 * Reads a collection from disk: every `.md` file under `<rootDir>/<name>`, compiled for its frontmatter,
 * headings and word count (in a built app, read from the bundle instead), then validated and sorted by
 * `collection`. The only module here that touches files.
 */
import { existsSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import type { Highlight, MarkdownHeading } from "../compiler/markdown";
import { builtModule } from "../built-modules";
import { isComponent, notAComponent } from "../server/component";
import {
  collection,
  CollectionError,
  type CollectionIssue,
  type CollectionOptions,
  type EntryData,
} from "./collection";
import type { ContentEntry, ContentSource, MarkdownComponent } from "./entry";
import type { TSchema } from "elysia";

/**
 * Options for {@link loadCollection}: a collection's options plus how its files are compiled.
 *
 * @example
 * ```ts
 * const posts = await loadCollection("app/content/blog", { pattern: "2026/*.md", sort: "date", order: "desc" });
 * ```
 */
export interface LoadCollectionOptions<
  Schema extends TSchema | undefined = undefined,
> extends CollectionOptions<Schema> {
  /** Files to include, relative to the collection directory. Defaults to every `.md` file below it. */
  readonly pattern?: string;
  /** Passed to the Markdown compiler, see `MarkdownOptions.allowHtml`. */
  readonly allowHtml?: boolean;
  /** Passed to the Markdown compiler; only affects `words`, not `load()`, which uses the loader's own. */
  readonly highlight?: Highlight;
}

/** Imports a compiled `.md` file through the Bun loader and checks it is a component. */
async function importPage(file: string): Promise<MarkdownComponent> {
  const module: unknown = await import(pathToFileURL(file).href);
  const page = typeof module === "object" && module !== null && "default" in module ? module.default : module;
  if (!isComponent(page)) throw notAComponent(page, file);
  return page;
}

/** What an entry takes from its compiled file. */
type Metadata = Pick<ContentSource, "frontmatter" | "headings" | "words">;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isHeading = (value: unknown): value is MarkdownHeading =>
  isRecord(value) && typeof value.depth === "number" && typeof value.text === "string" && typeof value.id === "string";

/**
 * The metadata of `file` from the bundle of a built app (decision 0880): the build compiled it with the page, so
 * the server needs neither the compiler nor its native parser. `null` in development, or for a file not bundled.
 */
function builtMetadata(file: string): Metadata | null {
  const module = builtModule(file);
  if (module === undefined) return null;
  const { frontmatter, headings, words } = module;
  if (!isRecord(frontmatter) || !Array.isArray(headings) || typeof words !== "number") return null;
  const valid: unknown[] = headings;
  return valid.every(isHeading) ? { frontmatter, headings: valid, words } : null;
}

/**
 * Compiles `file` for its metadata, as in development. Errors go to `issues`, and the result is then `null`. The
 * compiler is imported here, on first use, so an app that reads only built files never loads it.
 */
async function compileFile(
  file: string,
  display: string,
  options: Pick<LoadCollectionOptions, "allowHtml" | "highlight">,
  issues: CollectionIssue[],
): Promise<Metadata | null> {
  const [{ compileMarkdown }, { formatDiagnostic }] = await Promise.all([
    import("../compiler/markdown"),
    import("../compiler/codeframe"),
  ]);
  const source = await Bun.file(file).text();
  const compiled = compileMarkdown(source, {
    filename: display,
    id: display.replace(/\.[^./]+$/, ""),
    allowHtml: options.allowHtml ?? false,
    ...(options.highlight === undefined ? {} : { highlight: options.highlight }),
  });
  const errors = compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  for (const error of errors) {
    issues.push({ file: display, path: "", message: formatDiagnostic(error, source, display) });
  }
  if (errors.length > 0) return null;
  return { frontmatter: compiled.frontmatter, headings: compiled.headings, words: compiled.words };
}

/**
 * Loads the collection `name` from `<rootDir>/<name>`. Throws {@link CollectionError} when a file does not
 * compile or its frontmatter does not match the schema. Given several content folders (the layers', decision 0484),
 * a file of a later folder replaces the file at the same path in an earlier one.
 *
 * @example
 * ```ts
 * const posts = await loadCollection("app/content", "blog", {
 *   schema: t.Object({ title: t.String(), date: t.Date() }),
 * });
 * const Page = await posts[0]!.load();
 * ```
 */
export async function loadCollection<Schema extends TSchema | undefined = undefined>(
  rootDir: string | readonly string[],
  name: string,
  options: LoadCollectionOptions<Schema> = {},
): Promise<ContentEntry<EntryData<Schema>>[]> {
  if (isAbsolute(name) || name.split(/[\\/]/).includes("..")) {
    throw new TypeError(`A collection name is a folder inside the content directory, not "${name}".`);
  }
  // The path in the collection decides which folder's file is read: the last folder that has it.
  const found = new Map<string, string>();
  for (const base of typeof rootDir === "string" ? [rootDir] : rootDir) {
    const dir = join(base, name);
    if (!existsSync(dir)) continue;
    for (const path of await Array.fromAsync(new Bun.Glob(options.pattern ?? "**/*.md").scan({ cwd: dir }))) {
      found.set(path.replaceAll("\\", "/"), base);
    }
  }
  const files = [...found.keys()].sort();
  const sources: ContentSource[] = [];
  const issues: CollectionIssue[] = [];
  for (const path of files) {
    const base = found.get(path) ?? "";
    const file = join(base, name, path);
    const display = relative(base, file).replaceAll("\\", "/");
    const compiled = builtMetadata(file) ?? (await compileFile(file, display, options, issues));
    if (compiled === null) continue;
    sources.push({
      file: display,
      path: path.replaceAll("\\", "/"),
      ...compiled,
      load: () => importPage(file),
    });
  }
  if (issues.length > 0) throw new CollectionError(name, issues);
  return collection(name, sources, options);
}
