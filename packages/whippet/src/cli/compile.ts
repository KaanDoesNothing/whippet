/**
 * `whippet build --compile` (decision 0300): turns a finished build into one executable file. The executable is
 * Bun's single-file executable of `dist/server.js`, the same bundle `whippet start` runs and the prerender pass
 * used, with every other file of the build (`public/` with the prerendered pages and their compressed variants,
 * the extracted stylesheets, the browser runtime and the placeholders the router reads) embedded as assets.
 */
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { EXTERNAL } from "./build";
import { optionalPeersPlugin } from "./externals";
import { EMBED_MANIFEST, filesUnder, type EmbedManifest } from "./embedded";

/**
 * File name of the executable in the output folder: `server.exe` for Windows (the host's platform without a
 * target), else `server`.
 *
 * @example
 * ```ts
 * executableName("bun-windows-x64"); // "server.exe"
 * executableName("bun-linux-x64"); // "server"
 * ```
 */
export function executableName(
  target: Bun.Build.CompileTarget | undefined,
  platform: string = process.platform,
): string {
  const windows = target === undefined ? platform === "win32" : target.startsWith("bun-windows");
  return windows ? "server.exe" : "server";
}

/** Files of the build that are not embedded: the bundle itself, earlier executables and their source maps. */
const NOT_EMBEDDED = new Set(["server.js", "server.js.map", "server", "server.exe", "server.map", "server.exe.map"]);

/**
 * Options of {@link compileExecutable}.
 *
 * @example
 * ```ts
 * const options: CompileOptions = { root: "/repo/site", target: "bun-linux-x64", log: console.log, error: console.error };
 * ```
 */
export interface CompileOptions {
  /** The project folder. */
  readonly root: string;
  /** Output folder name inside `root`, the one `whippet build` wrote. Defaults to `dist`. */
  readonly outdir?: string;
  /** Cross-compilation target; the machine running the build when absent. */
  readonly target?: Bun.Build.CompileTarget;
  readonly log: (text: string) => void;
  readonly error: (text: string) => void;
}

/**
 * Compiles the build in `<root>/dist` into `dist/server` (`server.exe` for Windows) and returns the exit code.
 * The executable serves exactly like `whippet start`: `PORT`, `HOST`, `WHIPPET_SECRET` and the rest of the
 * environment are read when it runs, and `.env` in its working folder is loaded as Bun loads it for
 * `bun dist/server.js`. `bunfig.toml`, `tsconfig.json` and `package.json` are not read at runtime.
 *
 * @example
 * ```ts
 * if ((await runBuild(options)) === 0) process.exitCode = await compileExecutable({ ...options, target: "bun-linux-x64" });
 * ```
 */
export async function compileExecutable(options: CompileOptions): Promise<number> {
  const dist = join(options.root, options.outdir ?? "dist");
  const entries = (await readdir(dist, { withFileTypes: true })).filter((entry) => !NOT_EMBEDDED.has(entry.name));
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) files.push(...(await filesUnder(join(dist, entry.name))).map((f) => `${entry.name}/${f}`));
    else if (entry.isFile()) files.push(entry.name);
  }
  const manifest: EmbedManifest = { id: crypto.randomUUID(), builtAt: Date.now(), files: files.sort() };
  const manifestPath = join(options.root, ".whippet", "build", EMBED_MANIFEST);
  await Bun.write(manifestPath, `${JSON.stringify(manifest)}\n`);
  const name = executableName(options.target);
  const outfile = join(dist, name);
  await rm(outfile, { force: true });
  const result = await Bun.build({
    entrypoints: [join(dist, "server.js")],
    compile: {
      outfile,
      ...(options.target === undefined ? {} : { target: options.target }),
      // Each asset lands at the executable's root under its own name, which is where the bundle's
      // `import.meta.dir` points, so the build's layout is kept.
      assets: [...entries.map((entry) => join(dist, entry.name)), manifestPath],
      // The project's bunfig.toml preloads the `.whip` loader for development; the executable needs none of it.
      autoloadBunfig: false,
      autoloadTsconfig: false,
      autoloadPackageJson: false,
    },
    // A bare optional peer left by the build (not installed) stays bare, like the externals (decision 0830).
    plugins: [optionalPeersPlugin(options.root)],
    external: EXTERNAL,
    sourcemap: "linked",
    throw: false,
  });
  if (!result.success) {
    for (const log of result.logs) options.error(log.message);
    options.error("whippet build: compiling the executable failed; the rest of the build is in place.");
    return 1;
  }
  for (const log of result.logs) options.log(log.message);
  const target = options.target ?? "this machine";
  options.log(
    `whippet build: ${String(files.length)} files embedded into ${options.outdir ?? "dist"}/${name} for ${target}`,
  );
  return 0;
}
