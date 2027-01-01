/**
 * Packages a server bundle imports at startup, found in Bun's metafile (decision 0880).
 */
import { describe, expect, test } from "bun:test";
import type { BuildMetafile } from "bun";
import { join } from "node:path";
import { describeStartupImport, packageName, startupImports } from "../../src/cli/startup-imports";

type Imports = BuildMetafile["inputs"][string]["imports"];

function metafile(inputs: Record<string, Imports>, entry = "server.ts"): BuildMetafile {
  return {
    inputs: Object.fromEntries(Object.entries(inputs).map(([path, imports]) => [path, { bytes: 1, imports }])),
    outputs: { "server.js": { bytes: 1, inputs: {}, imports: [], exports: [], entryPoint: entry } },
  };
}

const root = process.cwd();

describe("startupImports", () => {
  test("a static import of an external package, with the shortest chain from the entry", () => {
    const found = startupImports(
      metafile({
        "server.ts": [
          { path: "app/a.ts", kind: "import-statement" },
          { path: "node_modules/whippet-lang/src/compiler/ts.ts", kind: "dynamic-import" },
        ],
        "app/a.ts": [{ path: "app/b.ts", kind: "import-statement" }],
        "app/b.ts": [{ path: "node_modules/whippet-lang/src/compiler/ts.ts", kind: "import-statement" }],
        "node_modules/whippet-lang/src/compiler/ts.ts": [
          { path: "/abs/node_modules/oxc-parser/index.js", kind: "import-statement", external: true },
        ],
      }),
      root,
    );
    // Reached through `import()`, and still imported at startup: Bun hoists the external import.
    expect(found).toEqual([{ name: "oxc-parser", chain: ["server.ts", "whippet-lang/src/compiler/ts.ts"] }]);
    expect(describeStartupImport(found[0]!)).toBe(
      "oxc-parser, imported by server.ts -> whippet-lang/src/compiler/ts.ts",
    );
  });

  test("lazy loads, built-in modules and unreachable files are not startup imports", () => {
    const found = startupImports(
      metafile({
        "server.ts": [
          { path: "oxc-parser", kind: "require-call", external: true },
          { path: "@opentelemetry/api", kind: "dynamic-import", external: true },
          { path: "node:fs", kind: "import-statement", external: true },
          { path: "module", kind: "import-statement", external: true },
          { path: "bun", kind: "import-statement", external: true },
          { path: "bun:sqlite", kind: "import-statement", external: true },
        ],
        "other.ts": [{ path: "prettier", kind: "import-statement", external: true }],
      }),
      root,
    );
    expect(found).toEqual([]);
  });

  test("each package once; paths in the project are shown relative to it", () => {
    const found = startupImports(
      metafile(
        {
          [join(root, "server.ts")]: [
            { path: "@scope/pkg/sub.js", kind: "import-statement", external: true },
            { path: "@scope/pkg", kind: "import-statement", external: true },
          ],
        },
        join(root, "server.ts"),
      ),
      root,
    );
    expect(found).toEqual([{ name: "@scope/pkg", chain: ["server.ts"] }]);
  });
});

describe("packageName", () => {
  test("bare specifiers and node_modules paths, scoped or not", () => {
    expect(packageName("prettier")).toBe("prettier");
    expect(packageName("prettier/standalone")).toBe("prettier");
    expect(packageName("@scope/pkg/x.js")).toBe("@scope/pkg");
    expect(packageName("C:\\app\\node_modules\\oxc-parser\\index.js")).toBe("oxc-parser");
    expect(packageName("/a/node_modules/.bun/x/node_modules/@s/p/i.js")).toBe("@s/p");
  });
});
