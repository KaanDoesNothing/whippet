/**
 * `whippet ui add <names...>` (decision 0662): copies components and the components they need into the project's
 * components folder, where they belong to the app. It shows every file before writing; a file that exists with
 * other content is a conflict unless `--overwrite`; files from a remote registry are written only with `--yes`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { mergeStylesheet } from "./css";
import { BUILT_IN_DIR, resolveItems, targetProblem, type RegistryItem, type RegistrySource } from "./registry";

/** One file `add` plans to write. */
export interface PlannedFile {
  /** Relative to the project, `/` separated. */
  readonly path: string;
  readonly content: string;
  readonly item: string;
  readonly state: "new" | "same" | "different";
}

/**
 * The files of `items` under the components folder `ui`, each with what is on disk now. Throws when two items
 * write different content to one path.
 *
 * @example
 * ```ts
 * planFiles("/srv/app", "app/components/ui", items).filter((file) => file.state === "different");
 * ```
 */
export function planFiles(root: string, ui: string, items: readonly RegistryItem[]): PlannedFile[] {
  const planned = new Map<string, PlannedFile>();
  for (const item of items) {
    for (const file of item.files) {
      const problem = targetProblem(file.target);
      if (problem !== null) throw new Error(`"${item.name}": ${problem}`);
      const path = `${ui}/${file.target.replace(/^@ui\//, "")}`;
      const previous = planned.get(path);
      if (previous !== undefined && previous.content !== file.content) {
        throw new Error(`"${previous.item}" and "${item.name}" both write ${path} with different content.`);
      }
      const absolute = join(root, path);
      const state = !existsSync(absolute)
        ? "new"
        : readFileSync(absolute, "utf8") === file.content
          ? "same"
          : "different";
      planned.set(path, { path, content: file.content, item: item.name, state });
    }
  }
  return [...planned.values()];
}

/** Options of {@link addComponents}. */
export interface AddOptions {
  readonly root: string;
  readonly ui: string;
  readonly overwrite: boolean;
  /** Write files from a remote registry; without it `add` only shows them. */
  readonly yes: boolean;
  /** The app's stylesheet, where items' `cssVars` and `css` go (decision 0679). */
  readonly css?: string;
}

/** Where `add` writes its messages. */
interface AddIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/** Merges the items' `cssVars` and `css` into the app's stylesheet (decision 0679). */
function mergeItemStyles(items: readonly RegistryItem[], options: AddOptions, io: AddIo): void {
  const styled = items.filter((item) => item.cssVars !== undefined || item.css !== undefined);
  if (styled.length === 0 || options.css === undefined) return;
  const path = join(options.root, options.css);
  if (!existsSync(path)) {
    io.stderr(
      `whippet ui: ${options.css} does not exist, so the CSS variables of ${styled.map((item) => item.name).join(", ")} were not added. Run whippet ui init.`,
    );
    return;
  }
  const before = readFileSync(path, "utf8");
  let after = before;
  for (const item of styled) after = mergeStylesheet(after, item.cssVars ?? {}, item.css ?? {});
  if (after === before) return;
  writeFileSync(path, after);
  io.stdout(
    `whippet ui: updated ${options.css} with the CSS variables of ${styled.map((item) => item.name).join(", ")}`,
  );
}

/**
 * Adds `names` from `source`: 0 when written (or nothing to do), 1 for a conflict or a remote registry without
 * `--yes` (nothing is written then).
 *
 * @example
 * ```ts
 * await addComponents(builtInRegistry(), ["dialog"], { root, ui: "app/components/ui", overwrite: false, yes: false }, io);
 * ```
 */
export async function addComponents(
  source: RegistrySource,
  names: readonly string[],
  options: AddOptions,
  io: AddIo,
): Promise<number> {
  const items = await resolveItems(source, names);
  const files = planFiles(options.root, options.ui, items);
  const extra = items.filter((item) => !names.includes(item.name)).map((item) => item.name);
  io.stdout(
    `whippet ui: ${items.length === 1 ? "1 component" : `${String(items.length)} components`} from the ${source.label} registry` +
      (extra.length > 0 ? ` (with ${extra.join(", ")}, which ${extra.length === 1 ? "it needs" : "they need"})` : "") +
      ":",
  );
  for (const file of files) {
    const note = file.state === "same" ? " (unchanged)" : file.state === "different" ? " (exists, different)" : "";
    io.stdout(`  ${file.path}${note}`);
  }
  const conflicts = files.filter((file) => file.state === "different");
  if (conflicts.length > 0 && !options.overwrite) {
    io.stderr(
      `whippet ui: ${conflicts.map((file) => file.path).join(", ")} ${conflicts.length === 1 ? "exists" : "exist"} with your changes. ` +
        "Nothing was written; pass --overwrite to replace them.",
    );
    return 1;
  }
  if (source.remote && !options.yes) {
    io.stderr(`whippet ui: these files come from ${source.label}. Read them, then run again with --yes to write them.`);
    return 1;
  }
  for (const file of files) {
    if (file.state === "same") continue;
    const path = join(options.root, file.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.content);
    io.stdout(`whippet ui: ${file.state === "new" ? "created" : "replaced"} ${file.path}`);
  }
  // The port's licence notice travels with the copied code (decision 0650).
  if (!source.remote) {
    const notice = join(options.root, options.ui, "LICENSE.md");
    if (!existsSync(notice)) {
      writeFileSync(notice, readFileSync(join(BUILT_IN_DIR, "LICENSE.md"), "utf8"));
      io.stdout(`whippet ui: created ${options.ui}/LICENSE.md (shadcn/ui and Lucide licence notices)`);
    }
  }
  mergeItemStyles(items, options, io);
  const packages = [...new Set(items.flatMap((item) => item.dependencies))];
  if (packages.length > 0) io.stdout(`whippet ui: these components use npm packages: bun add ${packages.join(" ")}`);
  return 0;
}
