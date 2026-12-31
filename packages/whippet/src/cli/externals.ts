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

/**
 * Optional peers whippet-lang imports only when a feature asks for them: `@opentelemetry/api` for
 * `telemetry.otelApi` (decision 0830).
 *
 * @example
 * ```ts
 * OPTIONAL_PEERS.includes("@opentelemetry/api"); // true
 * ```
 */
export const OPTIONAL_PEERS = ["@opentelemetry/api"];

/**
 * A `Bun.build` plugin for {@link OPTIONAL_PEERS}: bundled from the project's copy when it has one, so the app, its
 * libraries and whippet-lang share one module, and left as a bare import otherwise, which runs only when the feature
 * is turned on and then reports the missing package (decision 0830).
 *
 * @example
 * ```ts
 * await Bun.build({ entrypoints, plugins: [optionalPeersPlugin(root)] });
 * ```
 */
export function optionalPeersPlugin(root: string): BunPlugin {
  return {
    name: "whippet-optional-peers",
    setup(build) {
      build.onResolve({ filter: filterFor(OPTIONAL_PEERS) }, (args) => {
        // The importer's own resolution when it has one; else the project's copy, as one isolated install needs.
        if (args.importer !== "" && resolves(args.path, dirname(args.importer)) !== null) return undefined;
        const found = resolves(args.path, root);
        return found === null ? { path: args.path, external: true } : { path: found };
      });
    },
  };
}
