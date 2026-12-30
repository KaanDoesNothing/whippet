/**
 * Where the built server finds the packages `whippet build` leaves out of the bundle (decision 0282). They stay bare
 * imports when the project resolves them itself. In a workspace with isolated installs only `whippet-lang` depends
 * on `oxc-parser`, so `dist/server.js` could not find it when `content()` compiles Markdown at runtime; such an
 * import is written as the absolute path `whippet-lang` resolves it to instead.
 */
import type { BunPlugin } from "bun";
import { dirname } from "node:path";

/** `name` or `name/sub/path` for one of `packages`. */
function filterFor(packages: readonly string[]): RegExp {
  const names = packages.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^(?:${names.join("|")})(?:/.*)?$`);
}

function resolves(specifier: string, from: string): string | null {
  try {
    return Bun.resolveSync(specifier, from);
  } catch {
    return null;
  }
}

/**
 * A `Bun.build` plugin that marks `packages` external, keeping each import bare when `root` resolves it and using
 * the importer's resolution otherwise.
 *
 * @example
 * ```ts
 * await Bun.build({ entrypoints, plugins: [externalsPlugin(root, ["oxc-parser"]), whippetPlugin({ root })] });
 * ```
 */
export function externalsPlugin(root: string, packages: readonly string[]): BunPlugin {
  return {
    name: "whippet-externals",
    setup(build) {
      build.onResolve({ filter: filterFor(packages) }, (args) => {
        if (resolves(args.path, root) !== null || args.importer === "") return { path: args.path, external: true };
        const found = resolves(args.path, dirname(args.importer));
        return { path: (found ?? args.path).replaceAll("\\", "/"), external: true };
      });
    },
  };
}
