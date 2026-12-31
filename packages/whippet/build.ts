/**
 * Bundles every public entry point of `whippet-lang` into `dist/`.
 *
 * The package is consumed as TypeScript source inside this workspace (Bun runs it directly), so this build
 * is a check that every entry bundles for Bun without missing modules, and it produces the files a future
 * publish would ship (decision 0024). It never publishes anything.
 */
import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pkg from "./package.json" with { type: "json" };

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

const entrypoints = [
  "./src/index.ts",
  "./src/elysia.ts",
  "./src/config.ts",
  "./src/app.ts",
  "./src/bun.ts",
  "./src/auth.ts",
  "./src/session/index.ts",
  "./src/content/index.ts",
  "./src/i18n/index.ts",
  "./src/image.ts",
  "./src/realtime/index.ts",
  "./src/forms/index.ts",
  "./src/db/index.ts",
  "./src/data/index.ts",
  "./src/storage/index.ts",
  "./src/email/index.ts",
  "./src/flags/index.ts",
  "./src/register.ts",
  "./src/server/runtime.ts",
  "./src/client/store.ts",
  "./src/compiler/index.ts",
  "./src/cli.ts",
].map(here);

const outdir = here("./dist");
await rm(outdir, { recursive: true, force: true });

const result = await Bun.build({
  entrypoints,
  outdir,
  root: here("./src"),
  target: "bun",
  format: "esm",
  splitting: true,
  sourcemap: "linked",
  // Peer and native dependencies stay imports, so the app's own copies are used. Every peer in package.json is
  // listed (optional ones are loaded only by the feature that needs them), plus the dev tools loaded on demand.
  external: [
    ...Object.keys(pkg.peerDependencies),
    ...Object.keys(pkg.dependencies),
    "prettier",
    "prettier-plugin-whippet",
    "@iconify-json/*",
  ],
});

for (const log of result.logs) console.error(log);
if (!result.success) process.exit(1);
console.log(`Built ${String(result.outputs.filter((o) => o.kind === "entry-point").length)} entry points into dist/`);
