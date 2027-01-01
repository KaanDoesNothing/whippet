/**
 * Packages the server bundle imports when it starts (decision 0880). `Bun.build` hoists a static `import` of an
 * external package to the top of the bundle, even from a module only reached through `import()`, so the bundle
 * cannot start where that package is not installed: a Vercel function, or `dist/` copied without `node_modules`.
 * A `require()` or `import()` of one stays where it is and only runs when that code does.
 */
import type { BuildMetafile } from "bun";
import { isBuiltin } from "node:module";
import { isAbsolute, relative, resolve } from "node:path";

/**
 * A package the bundle imports at startup, with the modules from the entry to the one that imports it.
 *
 * @example
 * ```ts
 * const found: StartupImport = { name: "oxc-parser", chain: ["whippet.config.ts", "whippet-lang/src/compiler/ts.ts"] };
 * ```
 */
export interface StartupImport {
  readonly name: string;
  readonly chain: readonly string[];
}

const posix = (path: string): string => path.replaceAll("\\", "/");

/**
 * The package an external import path names: a bare specifier, or a path inside `node_modules`.
 *
 * @example
 * ```ts
 * packageName("/app/node_modules/@scope/pkg/index.js"); // "@scope/pkg"
 * ```
 */
export function packageName(path: string): string {
  const normalized = posix(path);
  const at = normalized.lastIndexOf("node_modules/");
  const rest = at === -1 ? normalized : normalized.slice(at + "node_modules/".length);
  const parts = rest.split("/");
  return rest.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? rest);
}

/**
 * A module path as shown in a chain: from its package on inside `node_modules`, else relative to the project, else
 * as given. Metafile paths are relative to the working folder.
 */
function shown(path: string, root: string): string {
  const normalized = posix(path);
  const at = normalized.lastIndexOf("node_modules/");
  if (at !== -1) return normalized.slice(at + "node_modules/".length);
  const inProject = posix(relative(root, resolve(path)));
  return inProject.startsWith("../") || isAbsolute(inProject) ? normalized : inProject;
}

const runtimeBuiltin = (path: string): boolean => path === "bun" || path.startsWith("bun:") || isBuiltin(path);

/**
 * The packages the bundle described by `metafile` imports at startup, each once, with the shortest import chain
 * from the entry point.
 *
 * @example
 * ```ts
 * const result = await Bun.build({ entrypoints, metafile: true, external: ["oxc-parser"] });
 * startupImports(result.metafile!, root); // [{ name: "oxc-parser", chain: [".whippet/build/server.ts", ...] }]
 * ```
 */
export function startupImports(metafile: BuildMetafile, root: string): StartupImport[] {
  const { inputs } = metafile;
  const entries = Object.values(metafile.outputs).flatMap((output) =>
    output.entryPoint === undefined ? [] : [output.entryPoint],
  );
  // Breadth first from the entry points, so each chain is a shortest one.
  const parent = new Map<string, string | null>(entries.map((entry) => [entry, null]));
  const queue = [...entries];
  const found = new Map<string, StartupImport>();
  // An array iterator also visits what is pushed while it runs.
  for (const from of queue) {
    for (const imported of inputs[from]?.imports ?? []) {
      if (imported.external === true) {
        const name = packageName(imported.path);
        if (imported.kind !== "import-statement" || runtimeBuiltin(imported.path) || found.has(name)) continue;
        const chain: string[] = [];
        for (let at: string | null | undefined = from; typeof at === "string"; at = parent.get(at)) {
          chain.unshift(shown(at, root));
        }
        found.set(name, { name, chain });
      } else if (!parent.has(imported.path) && imported.path in inputs) {
        parent.set(imported.path, from);
        queue.push(imported.path);
      }
    }
  }
  return [...found.values()];
}

/**
 * One line per package for an error or warning: its name and how the bundle reaches it.
 *
 * @example
 * ```ts
 * describeStartupImport({ name: "prettier", chain: ["app/a.ts"] }); // "prettier, imported by app/a.ts"
 * ```
 */
export function describeStartupImport(found: StartupImport): string {
  return `${found.name}, imported by ${found.chain.join(" -> ")}`;
}
