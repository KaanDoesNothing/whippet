import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { BunPlugin, OnResolveCallback, PluginBuilder } from "bun";
import { EXTERNAL } from "../../src/cli/build";
import { externalsPlugin, lazyParserPlugin, optionalPeersPlugin } from "../../src/cli/externals";
import { startupImports, type StartupImport } from "../../src/cli/startup-imports";
import { removeProject, tempProject } from "./helpers";

/** Runs the plugin's resolver for one import, as Bun.build would. */
async function resolveWith(
  root: string,
  path: string,
  importer: string,
  plugin: BunPlugin = externalsPlugin(root, ["oxc-parser"]),
): Promise<unknown> {
  const callbacks: OnResolveCallback[] = [];
  const builder = {
    onResolve: (_options: unknown, found: OnResolveCallback) => {
      callbacks.push(found);
      return builder;
    },
  };
  // Only `onResolve` is used by the plugin; the rest of the builder is never touched.
  await plugin.setup(builder as unknown as PluginBuilder);
  const resolve = callbacks[0];
  if (resolve === undefined) throw new Error("no onResolve registered");
  return resolve({ path, importer, namespace: "file", kind: "import-statement", resolveDir: "" });
}

const compiler = join(import.meta.dir, "../../src/compiler/ts.ts");

describe("externalsPlugin", () => {
  test("keeps an import bare when the project resolves the package itself", async () => {
    expect(await resolveWith(join(import.meta.dir, "../.."), "oxc-parser", compiler)).toEqual({
      path: "oxc-parser",
      external: true,
    });
  });

  test("uses whippet-lang's own copy when the project cannot resolve it (isolated installs)", async () => {
    const root = tempProject({ "package.json": "{}" });
    try {
      const result = await resolveWith(root, "oxc-parser", compiler);
      expect(result).toMatchObject({ external: true });
      const path: unknown = typeof result === "object" && result !== null ? Reflect.get(result, "path") : null;
      if (typeof path !== "string") throw new Error("no path");
      expect(path).toContain("/oxc-parser/");
      expect(path.startsWith("/") || /^[A-Za-z]:\//.test(path)).toBe(true);
    } finally {
      removeProject(root);
    }
  });
});

describe("optionalPeersPlugin", () => {
  const bridge = join(import.meta.dir, "../../src/telemetry/otel-register.ts");
  const api = "@opentelemetry/api";

  test("leaves an installed optional peer to Bun, so it is bundled once with the app's imports", async () => {
    const root = join(import.meta.dir, "../..");
    expect(await resolveWith(root, api, bridge, optionalPeersPlugin(root))).toBeUndefined();
  });

  test("uses the project's copy when only the project resolves it", async () => {
    const root = join(import.meta.dir, "../..");
    const outside = tempProject({ "a.ts": "" });
    try {
      const result = await resolveWith(root, api, join(outside, "a.ts"), optionalPeersPlugin(root));
      expect(String(Reflect.get(result as object, "path"))).toContain("opentelemetry");
      expect(Reflect.get(result as object, "external")).toBeUndefined();
    } finally {
      removeProject(outside);
    }
  });

  test("keeps a missing optional peer a bare import, which runs only when the feature is on", async () => {
    const root = tempProject({ "package.json": "{}", "a.ts": "" });
    try {
      expect(await resolveWith(root, api, join(root, "a.ts"), optionalPeersPlugin(root))).toEqual({
        path: api,
        external: true,
      });
      expect(await resolveWith(root, api, "", optionalPeersPlugin(root))).toEqual({ path: api, external: true });
    } finally {
      removeProject(root);
    }
  });

  test("a build of a project without the package succeeds", async () => {
    const root = tempProject({
      "package.json": "{}",
      "a.ts": 'export const load = () => import("@opentelemetry/api");\n',
    });
    try {
      const result = await Bun.build({
        entrypoints: [join(root, "a.ts")],
        target: "bun",
        plugins: [optionalPeersPlugin(root)],
      });
      expect(result.success).toBe(true);
      expect(await result.outputs[0]?.text()).toContain('import("@opentelemetry/api")');
    } finally {
      removeProject(root);
    }
  });
});

describe("lazyParserPlugin", () => {
  const index = join(import.meta.dir, "../../src/compiler/index.ts").replaceAll("\\", "/");
  // A bundle that contains the compiler and compiles only when asked, like a built server with content collections.
  const ENTRY = `import { compile } from ${JSON.stringify(index)};
console.log("started");
if (process.argv.includes("--compile")) {
  const { code, diagnostics } = compile("p {1 + 1}", { filename: "a.whip" });
  console.log(code.length > 0 ? "compiled" : diagnostics.map((diagnostic) => diagnostic.message).join("\\n"));
}
`;

  /** Bundles `dir/entry.ts` as `whippet build` would for a project at `root`, into `dir/out.js`. */
  async function bundle(dir: string, root: string): Promise<{ code: string; startup: StartupImport[] }> {
    const result = await Bun.build({
      entrypoints: [join(dir, "entry.ts")],
      target: "bun",
      format: "esm",
      plugins: [lazyParserPlugin(root), externalsPlugin(root, EXTERNAL)],
      external: EXTERNAL,
      metafile: true,
    });
    expect(result.success).toBe(true);
    const code = (await result.outputs[0]?.text()) ?? "";
    await Bun.write(join(dir, "out.js"), code);
    return { code, startup: result.metafile === undefined ? [] : startupImports(result.metafile, root) };
  }

  /** Runs `dir/out.js` without installing missing packages on the fly, as a deployed server would. */
  async function run(dir: string, ...args: string[]): Promise<{ code: number; out: string }> {
    const child = Bun.spawn([process.execPath, "--no-install", join(dir, "out.js"), ...args], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { code, out: out + err };
  }

  test("the bundle starts without the package, and says what is missing when it compiles", async () => {
    // The package's own folder resolves oxc-parser, so the bundle names it bare; the temp folder cannot find it.
    const dir = tempProject({ "package.json": "{}", "entry.ts": ENTRY });
    try {
      const { code, startup } = await bundle(dir, join(import.meta.dir, "../.."));
      expect(startup).toEqual([]);
      expect(code).toContain('__require("oxc-parser")');
      expect(await run(dir)).toEqual({ code: 0, out: "started\n" });
      // The compiler reports a failure of its parser as a diagnostic at the piece of code, with the reason.
      const compiled = await run(dir, "--compile");
      expect(compiled.code).toBe(0);
      expect(compiled.out).toContain("needs the oxc-parser package, which cannot be loaded here");
    } finally {
      removeProject(dir);
    }
  }, 30_000);

  test("where the package is found, it is loaded on first use (isolated installs: by its path)", async () => {
    const dir = tempProject({ "package.json": "{}", "entry.ts": ENTRY });
    try {
      const { code, startup } = await bundle(dir, dir);
      expect(startup).toEqual([]);
      expect(code).not.toMatch(/from\s*"[^"]*oxc-parser/);
      expect(code).toMatch(/__require\("[^"]*\/oxc-parser\/[^"]*"\)/);
      expect(await run(dir, "--compile")).toEqual({ code: 0, out: "started\ncompiled\n" });
    } finally {
      removeProject(dir);
    }
  }, 30_000);
});
