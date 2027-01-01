/**
 * Where the built server finds the packages `whippet build` leaves out of the bundle (decision 0282). They stay bare
 * imports when the project resolves them itself. In a workspace with isolated installs only `whippet-lang` depends
 * on `oxc-parser`, so `dist/server.js` could not find it if something compiled a template at runtime; such an
 * import is written as the absolute path `whippet-lang` resolves it to instead. The compiler's own import of
 * `oxc-parser` is made lazy, so the bundle starts without it (decision 0880).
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

/** How the bundle imports an external package: bare when `root` resolves it, else where `importer` finds it. */
function externalPath(specifier: string, importer: string, root: string): string {
  if (resolves(specifier, root) !== null || importer === "") return specifier;
  return (resolves(specifier, dirname(importer)) ?? specifier).replaceAll("\\", "/");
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
      build.onResolve({ filter: filterFor(packages) }, (args) => ({
        path: externalPath(args.path, args.importer, root),
        external: true,
      }));
    },
  };
}

const LAZY_NAMESPACE = "whippet-lazy-parser";

/**
 * The module the server bundle gets for `oxc-parser` (decision 0880): the exports `compiler/ts.ts` uses, loading the
 * package on first use. A static import of an external package is hoisted to the top of the bundle, even from a
 * module only reached through `import()`, so the compiler in the bundle (for Markdown that content collections
 * compile in development) would stop the server from starting wherever the native package is not installed: a
 * Vercel function, or `dist/` copied without `node_modules`. Bun can `require` the ES module package.
 */
const LAZY_PARSER = `let oxc;
function load() {
  if (oxc === undefined) {
    try {
      oxc = require("oxc-parser");
    } catch (error) {
      throw new Error(
        "whippet: compiling a template or Markdown file at runtime needs the oxc-parser package, which cannot be " +
          "loaded here. Compile it at build time with \`whippet build\`, or deploy node_modules with the server.",
        { cause: error },
      );
    }
  }
  return oxc;
}
export function parseSync(...args) {
  return load().parseSync(...args);
}
export const visitorKeys = new Proxy({}, { get: (_target, key) => load().visitorKeys[key] });
`;

/**
 * A `Bun.build` plugin that gives the compiler's `import ... from "oxc-parser"` a module that loads the package on
 * first use. The module is named after where the package is found, as {@link externalsPlugin} would import it, and
 * its own `require` stays external. Goes before `externalsPlugin`.
 *
 * @example
 * ```ts
 * await Bun.build({ entrypoints, plugins: [lazyParserPlugin(root), externalsPlugin(root, ["oxc-parser"])] });
 * ```
 */
export function lazyParserPlugin(root: string): BunPlugin {
  return {
    name: "whippet-lazy-parser",
    setup(build) {
      // The module's `require` of the package, by the name it was given: external, resolved at runtime.
      build.onResolve({ filter: /.*/, namespace: LAZY_NAMESPACE }, (args) => ({ path: args.path, external: true }));
      build.onResolve({ filter: /^oxc-parser$/ }, (args) => ({
        path: externalPath(args.path, args.importer, root),
        namespace: LAZY_NAMESPACE,
      }));
      build.onLoad({ filter: /.*/, namespace: LAZY_NAMESPACE }, (args) => ({
        contents: LAZY_PARSER.replace(`require("oxc-parser")`, `require(${JSON.stringify(args.path)})`),
        loader: "js",
      }));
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
