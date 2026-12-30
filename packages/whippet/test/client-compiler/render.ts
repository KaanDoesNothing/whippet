/**
 * Renders a small set of `.whip` files without the Bun loader: each is compiled with its file name as its id and
 * written to a temporary directory, with `.whip` imports pointing at the compiled siblings.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compile } from "../../src/compiler/index";
import { renderComponent, type Component } from "../../src/server/runtime";

const RUNTIME = join(import.meta.dir, "../../src/server/runtime.ts").replaceAll("\\", "/");

/** Compiles `files` (name to source), then renders `entry` with `props`. */
export async function render(files: Record<string, string>, entry: string, props: object): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "whippet-client-"));
  for (const [name, source] of Object.entries(files)) {
    const { code, diagnostics } = compile(source, { filename: name, id: name.replace(/\.whip$/, "") });
    if (diagnostics.length > 0) throw new Error(diagnostics.map((d) => `${d.code} ${d.message}`).join("\n"));
    const module = code
      .replace(`from "whippet-lang/runtime"`, `from ${JSON.stringify(RUNTIME)}`)
      .replace(/from "\.\/([\w]+)\.whip"/g, (_, base: string) => `from "./${base}.ts"`);
    writeFileSync(join(dir, name.replace(/\.whip$/, ".ts")), module);
  }
  // A dynamic import is typed by what it finds at runtime; compiled modules default-export a component.
  const module = (await import(join(dir, entry.replace(/\.whip$/, ".ts")))) as { default: Component<object> };
  return renderComponent(module.default, props, { children: null, slots: {}, context: {} }, "Entry");
}
