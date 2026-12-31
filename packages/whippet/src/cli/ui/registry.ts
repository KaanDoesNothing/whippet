/**
 * Registries for `whippet ui add` (decision 0663), in shadcn/ui's registry JSON format: an index (`registry.json`,
 * whose items list their files by path) and one item per component (`<name>.json`, whose files carry their
 * `content`). The built-in registry is the shadcn port in this package; `--registry <url>` reads one hosted over
 * HTTPS, with size limits, and every target path is checked before anything is written.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCss, parseCssVars, type CssRules, type CssVars } from "./css";

/**
 * One file of a registry item. `target` uses shadcn/ui's `@ui/` placeholder for the components folder.
 *
 * @example
 * ```ts
 * const file: RegistryFile = { path: "Button.whip", type: "registry:ui", target: "@ui/Button.whip", content: "..." };
 * ```
 */
export interface RegistryFile {
  readonly path: string;
  readonly type: string;
  readonly target: string;
  readonly content: string;
}

/**
 * A component of a registry, with what it needs: other items (`registryDependencies`) and npm packages.
 *
 * @example
 * ```ts
 * const item: RegistryItem = { name: "badge", type: "registry:ui", description: "", registryDependencies: [], dependencies: [], files: [] };
 * ```
 */
export interface RegistryItem {
  readonly name: string;
  readonly type: string;
  readonly title?: string;
  readonly description: string;
  readonly registryDependencies: readonly string[];
  readonly dependencies: readonly string[];
  readonly files: readonly RegistryFile[];
  /** CSS variables the item needs in the app's stylesheet (decision 0679). */
  readonly cssVars?: CssVars;
  /** CSS rules the item needs in the app's stylesheet (decision 0679). */
  readonly css?: CssRules;
}

/**
 * The entry of an item in a registry's index, without file contents.
 *
 * @example
 * ```ts
 * const entry: RegistryEntry = { name: "button", description: "A button", registryDependencies: [], targets: [] };
 * ```
 */
export interface RegistryEntry {
  readonly name: string;
  readonly description: string;
  readonly registryDependencies: readonly string[];
  /** The targets the index lists, when it lists files (shadcn/ui indexes do, without content). */
  readonly targets: readonly string[];
}

/**
 * Where items come from: the built-in registry or one over HTTPS.
 *
 * @example
 * ```ts
 * const source = builtInRegistry();
 * const items = await resolveItems(source, ["dialog"]); // lucide-icon, button, dialog
 * ```
 */
export interface RegistrySource {
  /** A name for messages: `built-in` or the URL. */
  readonly label: string;
  readonly remote: boolean;
  list(): Promise<readonly RegistryEntry[]>;
  /** The item, or `null` when the registry has no item of that name. */
  item(name: string): Promise<RegistryItem | null>;
}

/** Limits on what a remote registry may send (decision 0663). */
export const LIMITS = {
  /** One JSON document: an item with its files, or the index. */
  maxResponse: 1024 * 1024,
  /** One file of an item. */
  maxFile: 256 * 1024,
  maxFiles: 50,
  /** Items `add` resolves at once, dependencies included. */
  maxItems: 100,
  timeout: 10_000,
} as const;

/** Names are shadcn/ui's: lower-case words joined by `-`. */
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** File types the components folder may receive: templates, their TypeScript, styles and notices. */
const EXTENSIONS = /\.(?:whip|ts|css|md|json)$/;

/**
 * Whether `name` is a valid item name.
 *
 * @example
 * ```ts
 * isItemName("alert-dialog"); // true
 * isItemName("../x"); // false
 * ```
 */
export function isItemName(name: string): boolean {
  return NAME.test(name) && name.length <= 64;
}

/**
 * The problem with a file's target, or `null` when it is a plain relative path inside the components folder.
 *
 * @example
 * ```ts
 * targetProblem("@ui/Button.whip"); // null
 * targetProblem("../../.bashrc"); // "..."
 * ```
 */
export function targetProblem(target: string): string | null {
  const path = target.startsWith("@ui/") ? target.slice(4) : target;
  if (path === "" || path.includes("\\") || path.startsWith("/") || /^[A-Za-z]:/.test(path)) {
    return `the target "${target}" must be a relative path with / separators.`;
  }
  if (path.split("/").some((part) => part === "" || part === "." || part === "..")) {
    return `the target "${target}" must stay inside the components folder.`;
  }
  if (!EXTENSIONS.test(path)) return `the target "${target}" must be a .whip, .ts, .css, .md or .json file.`;
  return null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Checks a registry item document and returns it, or a message saying what is wrong. A file without `target` goes
 * to `@ui/<its file name>`.
 *
 * @example
 * ```ts
 * const item = parseItem(JSON.parse(body), "button");
 * if (typeof item === "string") throw new Error(item);
 * ```
 */
export function parseItem(value: unknown, expected: string): RegistryItem | string {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return `the item "${expected}" is not an object.`;
  const name: unknown = Reflect.get(value, "name");
  if (name !== expected)
    return `asked for "${expected}" but the registry answered ${typeof name === "string" ? `"${name}"` : "no name"}.`;
  const rawFiles: unknown = Reflect.get(value, "files");
  const list: unknown[] = Array.isArray(rawFiles) ? rawFiles : [];
  if (list.length > LIMITS.maxFiles) return `the item "${expected}" has more than ${String(LIMITS.maxFiles)} files.`;
  const files: RegistryFile[] = [];
  for (const file of list) {
    if (typeof file !== "object" || file === null) return `a file of "${expected}" is not an object.`;
    const path = text(Reflect.get(file, "path"));
    const content: unknown = Reflect.get(file, "content");
    if (typeof content !== "string") return `the file "${path}" of "${expected}" has no content.`;
    if (content.length > LIMITS.maxFile) return `the file "${path}" of "${expected}" is larger than 256 kB.`;
    const target = text(Reflect.get(file, "target")) || `@ui/${path.split("/").pop() ?? path}`;
    const problem = targetProblem(target);
    if (problem !== null) return `"${expected}": ${problem}`;
    files.push({ path, type: text(Reflect.get(file, "type")) || "registry:ui", target, content });
  }
  const dependencies = strings(Reflect.get(value, "registryDependencies"));
  const bad = dependencies.find((dependency) => !isItemName(dependency));
  if (bad !== undefined) {
    return `"${expected}" depends on "${bad}", which is not an item name (other registries' URLs are not followed).`;
  }
  const title = text(Reflect.get(value, "title"));
  const cssVars = parseCssVars(Reflect.get(value, "cssVars"));
  if (typeof cssVars === "string") return `"${expected}": ${cssVars}`;
  const css = parseCss(Reflect.get(value, "css"));
  if (typeof css === "string") return `"${expected}": ${css}`;
  return {
    name: expected,
    type: text(Reflect.get(value, "type")) || "registry:ui",
    ...(title === "" ? {} : { title }),
    description: text(Reflect.get(value, "description")),
    registryDependencies: dependencies,
    dependencies: strings(Reflect.get(value, "dependencies")),
    files,
    ...(cssVars === null ? {} : { cssVars }),
    ...(css === null ? {} : { css }),
  };
}

/** The `items` array of a registry index, or `null` when it has none. */
function itemsOf(index: unknown): unknown[] | null {
  const items: unknown = typeof index === "object" && index !== null ? Reflect.get(index, "items") : undefined;
  return Array.isArray(items) ? items : null;
}

/** The targets of an index entry's files, leaving out any that would leave the components folder. */
function targetsOf(files: unknown): string[] {
  if (!Array.isArray(files)) return [];
  return files
    .map((file: unknown) => (typeof file === "object" && file !== null ? text(Reflect.get(file, "target")) : ""))
    .filter((target) => target !== "" && targetProblem(target) === null);
}

function entries(index: unknown): RegistryEntry[] | string {
  const items = itemsOf(index);
  if (items === null) return "the registry index has no items.";
  return items
    .filter((item): item is object => typeof item === "object" && item !== null)
    .map((item) => ({
      name: text(Reflect.get(item, "name")),
      description: text(Reflect.get(item, "description")),
      registryDependencies: strings(Reflect.get(item, "registryDependencies")),
      targets: targetsOf(Reflect.get(item, "files")),
    }))
    .filter((entry) => isItemName(entry.name));
}

/** The folder of the shadcn port, which is the built-in registry. */
export const BUILT_IN_DIR = join(import.meta.dir, "..", "..", "ui", "shadcn");

/**
 * The built-in registry: `src/ui/shadcn/registry.json` with the files next to it.
 *
 * @example
 * ```ts
 * const button = await builtInRegistry().item("button");
 * ```
 */
export function builtInRegistry(dir = BUILT_IN_DIR): RegistrySource {
  const index: unknown = JSON.parse(readFileSync(join(dir, "registry.json"), "utf8"));
  const listed = entries(index);
  const raw = (itemsOf(index) ?? []).filter((item): item is object => typeof item === "object" && item !== null);
  return {
    label: "built-in",
    remote: false,
    list: () => Promise.resolve(typeof listed === "string" ? [] : listed),
    item: (name) => {
      try {
        return Promise.resolve(read(name));
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
  };

  function read(name: string): RegistryItem | null {
    const found = raw.find((item) => Reflect.get(item, "name") === name);
    if (found === undefined) return null;
    // The index lists files by path; the built-in registry reads their content from the folder.
    const filesValue: unknown = Reflect.get(found, "files");
    const files = (Array.isArray(filesValue) ? filesValue : [])
      .filter((file): file is object => typeof file === "object" && file !== null)
      .map((file) => ({ ...file, content: readFileSync(join(dir, text(Reflect.get(file, "path"))), "utf8") }));
    const parsed = parseItem({ ...found, files }, name);
    if (typeof parsed === "string") throw new Error(`the built-in registry is broken: ${parsed}`);
    return parsed;
  }
}

/** A fetch that tests can replace. */
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** Reads a response body as text, refusing it once it passes `limit` bytes. */
async function limitedText(response: Response, limit: number): Promise<string | null> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > limit) return null;
  const reader = response.body?.getReader();
  if (reader === undefined) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * The URL of an item of a remote registry: `{name}` in `base` is replaced, otherwise `<base>/<name>.json`, as
 * shadcn/ui's CLI reads registries.
 *
 * @example
 * ```ts
 * itemUrl("https://example.com/r", "button"); // "https://example.com/r/button.json"
 * itemUrl("https://example.com/r/{name}.json", "registry"); // "https://example.com/r/registry.json"
 * ```
 */
export function itemUrl(base: string, name: string): string {
  return base.includes("{name}") ? base.replaceAll("{name}", name) : `${base.replace(/\/+$/, "")}/${name}.json`;
}

/**
 * A registry over HTTPS (decision 0663). Plain `http:` is refused, except for `localhost` when `allowLocal` is set
 * (tests). Redirects are not followed, so the host that was named is the host that answers.
 *
 * @example
 * ```ts
 * const source = remoteRegistry("https://ui.example.com/r");
 * if (typeof source === "string") console.error(source);
 * ```
 */
export function remoteRegistry(
  base: string,
  options: { readonly fetch?: Fetcher; readonly allowLocal?: boolean } = {},
): RegistrySource | string {
  let url: URL;
  try {
    url = new URL(itemUrl(base, "registry"));
  } catch {
    return `--registry needs a URL, such as https://example.com/r; got "${base}".`;
  }
  const local = options.allowLocal === true && url.protocol === "http:" && url.hostname === "localhost";
  if (url.protocol !== "https:" && !local)
    return `--registry must use https:, so what is copied cannot be changed on the way.`;
  const fetcher: Fetcher = options.fetch ?? ((target, init) => fetch(target, init));
  const load = async (name: string): Promise<unknown> => {
    const target = itemUrl(base, name);
    const response = await fetcher(target, {
      redirect: "error",
      signal: AbortSignal.timeout(LIMITS.timeout),
      headers: { accept: "application/json" },
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${target} answered ${String(response.status)}.`);
    const body = await limitedText(response, LIMITS.maxResponse);
    if (body === null) throw new Error(`${target} is larger than 1 MB.`);
    try {
      return JSON.parse(body);
    } catch {
      throw new Error(`${target} is not JSON.`);
    }
  };
  return {
    label: base,
    remote: true,
    list: async () => {
      const index = await load("registry");
      const listed = index === null ? "the registry has no registry.json." : entries(index);
      if (typeof listed === "string") throw new Error(listed);
      return listed;
    },
    item: async (name) => {
      const value = await load(name);
      if (value === null) return null;
      const parsed = parseItem(value, name);
      if (typeof parsed === "string") throw new Error(parsed);
      return parsed;
    },
  };
}

/**
 * The items `names` need, dependencies first, each once. Throws on an unknown name or too many items.
 *
 * @example
 * ```ts
 * (await resolveItems(builtInRegistry(), ["pagination"])).map((item) => item.name);
 * // ["lucide-icon", "button", "pagination"]
 * ```
 */
export async function resolveItems(source: RegistrySource, names: readonly string[]): Promise<RegistryItem[]> {
  const done = new Map<string, RegistryItem>();
  const visiting = new Set<string>();
  const visit = async (name: string, from: string | null): Promise<void> => {
    if (done.has(name) || visiting.has(name)) return;
    if (!isItemName(name)) throw new Error(`"${name}" is not a component name.`);
    if (done.size >= LIMITS.maxItems) throw new Error(`more than ${String(LIMITS.maxItems)} items to add.`);
    visiting.add(name);
    const item = await source.item(name);
    if (item === null) {
      throw new Error(
        from === null
          ? `the ${source.label} registry has no "${name}". Run whippet ui list to see the components.`
          : `"${from}" needs "${name}", which the ${source.label} registry does not have.`,
      );
    }
    for (const dependency of item.registryDependencies) await visit(dependency, name);
    visiting.delete(name);
    done.set(name, item);
  };
  for (const name of names) await visit(name, null);
  return [...done.values()];
}
