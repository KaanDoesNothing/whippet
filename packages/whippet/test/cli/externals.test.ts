import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { OnResolveCallback, PluginBuilder } from "bun";
import { externalsPlugin } from "../../src/cli/externals";
import { removeProject, tempProject } from "./helpers";

/** Runs the plugin's resolver for one import, as Bun.build would. */
async function resolveWith(root: string, path: string, importer: string): Promise<unknown> {
  const callbacks: OnResolveCallback[] = [];
  const builder = {
    onResolve: (_options: unknown, found: OnResolveCallback) => {
      callbacks.push(found);
      return builder;
    },
  };
  // Only `onResolve` is used by the plugin; the rest of the builder is never touched.
  await externalsPlugin(root, ["oxc-parser"]).setup(builder as unknown as PluginBuilder);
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
