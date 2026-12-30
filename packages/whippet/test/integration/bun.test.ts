import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import type { PluginBuilder } from "bun";
import { formatDiagnostic as compilerFormatDiagnostic } from "../../src/compiler/codeframe";
import { componentId, formatDiagnostic, projectPath, whippetPlugin, WhippetCompileError } from "../../src/bun";
import type { Diagnostic } from "../../src/compiler/index";

const root = resolve("/projects/app");
const inRoot = (...parts: string[]) => join(root, ...parts);

describe("component ids", () => {
  test("are project-relative paths without extension, with posix separators", () => {
    expect(componentId(inRoot("views", "Login.whip"), root)).toBe("views/Login");
    expect(componentId(inRoot("views", "components", "StatTile.whip"), root)).toBe("views/components/StatTile");
    expect(projectPath(inRoot("views", "Login.whip"), root)).toBe("views/Login.whip");
  });

  test("do not contain the platform separator", () => {
    // On Windows `sep` is a backslash; the id must still use `/`.
    expect(componentId(`${root}${sep}a${sep}b${sep}C.whip`, root)).toBe("a/b/C");
  });

  test("ignore a trailing separator on the root", () => {
    expect(componentId(inRoot("x", "Y.whip"), root + sep)).toBe("x/Y");
  });

  test("keep dots inside names and only strip the final .whip", () => {
    expect(componentId(inRoot("..hidden", "a.b.whip"), root)).toBe("..hidden/a.b");
  });

  test("refuse files outside the root", () => {
    expect(() => componentId(resolve("/projects/other/X.whip"), root)).toThrow("outside the project root");
    expect(() => componentId(root, root)).toThrow("outside the project root");
  });

  test.if(process.platform === "win32")("refuse files on another drive", () => {
    expect(() => componentId("Z:\\elsewhere\\X.whip", "C:\\app")).toThrow("outside the project root");
  });
});

const at = (line: number, column: number, offset = 0) => ({ line, column, offset });

describe("formatDiagnostic", () => {
  // The printer itself is tested with the compiler (test/parser/lowlevel.test.ts); here only the re-export.
  test("is the compiler's printer", () => {
    expect(formatDiagnostic).toBe(compilerFormatDiagnostic);
  });
});

describe("WhippetCompileError", () => {
  test("lists every error with its frame and keeps all diagnostics", () => {
    const error: Diagnostic = {
      code: "WHIP1001",
      severity: "error",
      message: "Tab.",
      span: { start: at(1, 1), end: at(1, 2) },
    };
    const warning: Diagnostic = { ...error, code: "WHIP2001", severity: "warning", message: "Careful." };
    const thrown = new WhippetCompileError("v/A.whip", "\tp", [error, warning, { ...error, message: "Again." }]);
    expect(thrown.message).toStartWith(
      "Cannot compile v/A.whip (2 errors):\n\nerror WHIP1001: Tab.\n  --> v/A.whip:1:1",
    );
    expect(thrown.message).toContain("Again.");
    expect(thrown.message).not.toContain("Careful.");
    expect(thrown.diagnostics).toHaveLength(3);
    expect(new WhippetCompileError("v/A.whip", "\tp", [error]).message).toContain("(1 error)");
  });
});

/** Captures the callbacks a plugin registers, without running Bun's bundler. */
function capture() {
  const resolvers: Parameters<PluginBuilder["onResolve"]>[1][] = [];
  const builder = {
    onResolve: (_options: unknown, callback: Parameters<PluginBuilder["onResolve"]>[1]) => {
      resolvers.push(callback);
      return builder;
    },
    onLoad: () => builder,
  };
  // The plugin only calls onResolve and onLoad; the rest of PluginBuilder is not needed here.
  void whippetPlugin({ root }).setup(builder as unknown as PluginBuilder);
  return resolvers;
}

describe("whippetPlugin", () => {
  test("resolves the runtime import of compiled code to the runtime next to the compiler", async () => {
    const [resolveRuntime] = capture();
    const args = { path: "whippet-lang/runtime", importer: inRoot("views", "A.whip"), kind: "import-statement" };
    // The Bun types require more fields than the callback reads.
    const result = await resolveRuntime?.(args as Parameters<NonNullable<typeof resolveRuntime>>[0]);
    expect(result).toEqual({ path: resolve(import.meta.dir, "../../src/server/runtime.ts") });
  });

  test("leaves the runtime import of other modules to Bun", async () => {
    const [resolveRuntime] = capture();
    const args = { path: "whippet-lang/runtime", importer: inRoot("server.ts"), kind: "import-statement" };
    // The Bun types require more fields than the callback reads.
    expect(await resolveRuntime?.(args as Parameters<NonNullable<typeof resolveRuntime>>[0])).toBeUndefined();
  });
});

// Needs compile() (codegen agent). Expected: Bun.build bundles a .whip import into a module whose default export
// renders "<p>Hi</p>", and a tab-indented file fails the build with WHIP1001 and its code frame.
describe("Bun.build with whippetPlugin", () => {
  async function build(files: Record<string, string>) {
    const dir = await mkdtemp(join(tmpdir(), "whippet-build-"));
    try {
      for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
      return await Bun.build({
        entrypoints: [join(dir, "entry.ts")],
        target: "bun",
        plugins: [whippetPlugin({ root: dir })],
        throw: false,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  test("bundles a .whip import", async () => {
    const result = await build({
      "entry.ts": `import Hi from "./Hi.whip";\nexport default Hi;\n`,
      "Hi.whip": "p Hi\n",
    });
    expect(result.logs.map(String)).toEqual([]);
    expect(result.success).toBe(true);
    const [output] = result.outputs;
    const text = (await output?.text()) ?? "";
    expect(text).toContain(`"Hi"`);
  });

  test("fails with a code frame on a compile error", async () => {
    const result = await build({
      "entry.ts": `import Bad from "./Bad.whip";\nexport default Bad;\n`,
      "Bad.whip": "div\n\tp x\n",
    });
    expect(result.success).toBe(false);
    const logs = result.logs.map(String).join("\n");
    expect(logs).toContain("error WHIP1001: Tabs are not allowed for indentation.\n  --> Bad.whip:2:1");
    expect(logs).toContain(" 2 |   p x");
  });
});
