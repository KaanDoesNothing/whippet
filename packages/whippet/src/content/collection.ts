/**
 * Collections: validated, typed and sorted content entries (decision 0144). Pure: no file access.
 *
 * Frontmatter is checked against an Elysia `t` schema, the same schemas routes use, and decoded by it, so
 * `t.Date()` turns a YAML date into a `Date`.
 */
import type { Static, TSchema } from "elysia";
import { TypeCompiler } from "elysia/type-system";
import { readingTime, slugFromPath, WORDS_PER_MINUTE, type ContentEntry, type ContentSource } from "./entry";

/**
 * The type of an entry's `data`: the schema's type, or plain frontmatter without a schema.
 *
 * @example
 * ```ts
 * const schema = t.Object({ title: t.String() });
 * type Post = EntryData<typeof schema>; // { title: string }
 * ```
 */
export type EntryData<Schema extends TSchema | undefined> = Schema extends TSchema
  ? Static<Schema>
  : Readonly<Record<string, unknown>>;

/**
 * How a collection is validated and sorted.
 *
 * @example
 * ```ts
 * const schema = t.Object({ title: t.String(), date: t.Date() });
 * const options: CollectionOptions<typeof schema> = { schema, sort: "date", order: "desc" };
 * ```
 */
export interface CollectionOptions<Schema extends TSchema | undefined = undefined> {
  /** Frontmatter schema, for example `t.Object({ title: t.String(), date: t.Date() })`. */
  readonly schema?: Schema;
  /**
   * The frontmatter key to sort by, or a compare function. Defaults to `date`. Entries without the key come
   * last; ties are ordered by slug.
   */
  readonly sort?: string | ((a: ContentEntry<EntryData<Schema>>, b: ContentEntry<EntryData<Schema>>) => number);
  /** Order for a sort key. Defaults to `desc`, newest first. Ignored for a compare function. */
  readonly order?: "asc" | "desc";
  /** For reading time. Defaults to 200. */
  readonly wordsPerMinute?: number;
}

/**
 * One problem with one entry.
 *
 * @example
 * ```ts
 * const issue: CollectionIssue = { file: "app/content/blog/hello.md", path: "/date", message: "Expected a date" };
 * ```
 */
export interface CollectionIssue {
  readonly file: string;
  /** JSON pointer to the frontmatter value, such as `/date`, or `""` for the whole entry. */
  readonly path: string;
  readonly message: string;
}

/**
 * Thrown when entries do not compile or do not match the schema. Lists every problem, not just the first.
 *
 * @example
 * ```ts
 * try {
 *   await loadCollection("app/content/blog", { schema });
 * } catch (error) {
 *   if (error instanceof CollectionError) for (const issue of error.issues) console.error(issue.file, issue.message);
 * }
 * ```
 */
export class CollectionError extends Error {
  readonly issues: readonly CollectionIssue[];

  constructor(name: string, issues: readonly CollectionIssue[]) {
    const lines = issues.map(
      (issue) => `  ${issue.file}${issue.path === "" ? "" : ` ${issue.path}`}: ${issue.message}`,
    );
    super(`The collection "${name}" has ${String(issues.length)} problem(s):\n${lines.join("\n")}`);
    this.name = "CollectionError";
    this.issues = issues;
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

/** A value as something comparable: dates and date strings as time, numbers as is, the rest as text. */
function sortValue(value: unknown): number | string | null {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const time = ISO_DATE.test(value) ? Date.parse(value) : Number.NaN;
    return Number.isNaN(time) ? value : time;
  }
  return value === null || value === undefined ? null : JSON.stringify(value);
}

function compareValues(a: unknown, b: unknown): number {
  const x = sortValue(a);
  const y = sortValue(b);
  if (typeof x === "number" && typeof y === "number") return x - y;
  return String(x).localeCompare(String(y));
}

function byKey<Data>(key: string, order: "asc" | "desc"): (a: ContentEntry<Data>, b: ContentEntry<Data>) => number {
  const valueOf = (entry: ContentEntry<Data>): unknown =>
    // Frontmatter is always a mapping, so a non-null object here can be read by key.
    typeof entry.data === "object" && entry.data !== null ? (entry.data as Record<string, unknown>)[key] : undefined;
  return (a, b) => {
    const x = valueOf(a);
    const y = valueOf(b);
    const missingX = x === undefined || x === null;
    const missingY = y === undefined || y === null;
    if (missingX || missingY) return missingX === missingY ? 0 : missingX ? 1 : -1;
    const compared = compareValues(x, y);
    return order === "asc" ? compared : -compared;
  };
}

/**
 * Validates, types and sorts compiled entries. Throws {@link CollectionError} listing every entry whose
 * frontmatter does not match the schema, and every slug used twice.
 *
 * @example
 * ```ts
 * const posts = collection("blog", sources, { schema: t.Object({ title: t.String(), date: t.Date() }) });
 * posts[0]?.data.date; // a Date, newest first
 * ```
 */
export function collection<Schema extends TSchema | undefined = undefined>(
  name: string,
  sources: readonly ContentSource[],
  options: CollectionOptions<Schema> = {},
): ContentEntry<EntryData<Schema>>[] {
  const checker = options.schema === undefined ? null : TypeCompiler.Compile(options.schema);
  const issues: CollectionIssue[] = [];
  const entries: ContentEntry<EntryData<Schema>>[] = [];
  const slugs = new Map<string, string>();
  for (const source of sources) {
    const { frontmatter } = source;
    if (checker !== null && !checker.Check(frontmatter)) {
      // TypeBox reports a missing value twice ("required", then "expected string"); the first says it best.
      const paths = new Set<string>();
      for (const error of checker.Errors(frontmatter)) {
        if (!paths.has(error.path)) issues.push({ file: source.file, path: error.path, message: error.message });
        paths.add(error.path);
      }
      continue;
    }
    // The schema accepted the frontmatter, so decoding yields its static type; without one, data is the
    // frontmatter itself, which is what EntryData<undefined> describes.
    const data = (checker === null ? frontmatter : checker.Decode(frontmatter)) as EntryData<Schema>;
    const slug = typeof frontmatter.slug === "string" ? frontmatter.slug : slugFromPath(source.path);
    const other = slugs.get(slug);
    if (other !== undefined) {
      issues.push({ file: source.file, path: "", message: `has the slug "${slug}", already used by ${other}` });
      continue;
    }
    slugs.set(slug, source.file);
    entries.push({
      slug,
      path: source.path,
      file: source.file,
      data,
      headings: source.headings,
      words: source.words,
      readingTime: readingTime(source.words, options.wordsPerMinute ?? WORDS_PER_MINUTE),
      load: source.load,
    });
  }
  if (issues.length > 0) throw new CollectionError(name, issues);
  const compare =
    typeof options.sort === "function"
      ? options.sort
      : byKey<EntryData<Schema>>(options.sort ?? "date", options.order ?? "desc");
  return entries.sort((a, b) => compare(a, b) || a.slug.localeCompare(b.slug));
}
