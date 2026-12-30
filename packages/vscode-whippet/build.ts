/**
 * Bundles the extension into `dist/` (decision 0230): `extension.cjs`, the client VS Code loads, and
 * `server.mjs`, the language server it starts with Node, with the compiler, TypeScript and Prettier inside. TypeScript
 * looks for its `lib.*.d.ts` files next to the running script, so they are copied beside the server, and
 * oxc-parser's native binding goes into `dist/node_modules`. The result runs on the platform it was built on.
 *
 * Packaging (`vsce package`) and publishing are never run by this script.
 */
import { cp, readdir, realpath, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const outdir = here("./dist");

async function bundle(options: Bun.BuildConfig): Promise<void> {
  const result = await Bun.build(options);
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
}

await rm(outdir, { recursive: true, force: true });

await bundle({
  entrypoints: [here("./src/extension.ts")],
  outdir,
  target: "node",
  format: "cjs",
  naming: "[name].cjs",
  // Provided by VS Code at run time.
  external: ["vscode"],
  sourcemap: "linked",
});

await bundle({
  entrypoints: [here("./src/server/main.ts")],
  outdir,
  target: "node",
  format: "esm",
  naming: "server.mjs",
  // The compiler parses TypeScript with oxc-parser, whose native binding cannot be bundled. It is copied into
  // dist/node_modules below, where Node finds it from server.mjs.
  external: ["oxc-parser"],
  sourcemap: "linked",
});

const typescriptLib = dirname(fileURLToPath(import.meta.resolve("typescript")));
const libraries = (await readdir(typescriptLib)).filter((name) => /^lib\..*\.d\.ts$/.test(name));
await Promise.all(libraries.map((name) => cp(join(typescriptLib, name), join(outdir, name))));

// oxc-parser with its installed platform binding: Bun keeps a package and its dependencies side by side in one
// `node_modules` folder of its store, so that folder is copied whole, following links.
const oxc = dirname(await realpath(join(here("./node_modules"), "oxc-parser")));
await cp(oxc, join(outdir, "node_modules"), { recursive: true, dereference: true });

console.log(
  `Built dist/extension.cjs, dist/server.mjs, oxc-parser and ${String(libraries.length)} TypeScript libraries.`,
);
