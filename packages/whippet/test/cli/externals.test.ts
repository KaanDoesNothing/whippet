import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { BunPlugin, OnResolveCallback, PluginBuilder } from "bun";
import { externalsPlugin, optionalPeersPlugin } from "../../src/cli/externals";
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
