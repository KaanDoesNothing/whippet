import { expect, test } from "bun:test";
import { compile } from "../../src/compiler/index";

// A trailing `//` comment in a prop type or default used to swallow the generated `;` or `)` after it.
test("comments after prop types and defaults keep the module valid", async () => {
  const source =
    "@props\n  title: string // shown in the heading\n  count: number = 1 // starts at one\n\np {title} {count}\n";
  const { code, diagnostics } = compile(source, { filename: "A.whip", id: "A" });
  expect(diagnostics).toEqual([]);
  const transpiled = new Bun.Transpiler({ loader: "ts" }).transformSync(code);
  expect(transpiled).toContain("count = 1");
  const url = `data:text/javascript;base64,${Buffer.from(transpiled.replace('"whippet-lang/runtime"', JSON.stringify(Bun.resolveSync("../../src/server/runtime.ts", import.meta.dir)))).toString("base64")}`;
  const mod = (await import(url)) as { default: { render: (props: object) => Promise<string> } }; // Shape of a compiled module (decision 0003).
  expect(await mod.default.render({ title: "Hi" })).toBe("<p>Hi 1</p>");
});
