/**
 * Where the UI kit lives (decision 0520): its files get ids under `whippet-lang/ui/` wherever the package is
 * installed, and the `ui` module offers only the public components to auto-imports.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { componentId, projectPath } from "../../src/bun";
import type { ModuleHost } from "../../src/modules/define";
import { ui } from "../../src/ui/index";

const KIT = join(import.meta.dir, "../../src/ui");

describe("UI kit paths", () => {
  test("kit files get package ids, whatever the project root", () => {
    const tabs = join(KIT, "components", "Tabs.whip");
    expect(projectPath(tabs, join(KIT, "..", "..", "..", "..", "examples", "ui"))).toBe(
      "whippet-lang/ui/components/Tabs.whip",
    );
    expect(componentId(tabs, "C:\\elsewhere")).toBe("whippet-lang/ui/components/Tabs");
    expect(projectPath(join(KIT, "styles", "tabs.css"), KIT)).toBe("whippet-lang/ui/styles/tabs.css");
  });

  test("the module adds the public components folder, not the internal parts", () => {
    const dirs: string[] = [];
    const context: Pick<ModuleHost, "addComponentsDir"> = { addComponentsDir: (dir) => dirs.push(dir) };
    // Only `addComponentsDir` is used by this module; the rest of the context is never read.
    void ui.setup({}, context as ModuleHost);
    expect(dirs).toEqual([join(KIT, "components")]);
    expect(ui.meta.name).toBe("whippet-lang/ui");
  });
});
