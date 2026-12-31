/**
 * `whippet check` types the props of `whippet-lang/ui` components imported by package path (decision 0520), like
 * the project's own `.whip` files.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { problems, project, TYPE_CHECK_TIMEOUT } from "../check/helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

/** A throwaway project whose `node_modules/whippet-lang` is this package, as a workspace or an install links it. */
function withKit(files: Readonly<Record<string, string>>): string {
  const dir = project(files);
  mkdirSync(join(dir, "node_modules"), { recursive: true });
  // A junction needs no extra rights on Windows and is a plain directory link elsewhere.
  symlinkSync(join(import.meta.dir, "../.."), join(dir, "node_modules", "whippet-lang"), "junction");
  return dir;
}

describe("typed props of the UI kit", () => {
  test("correct props pass", () => {
    const dir = withKit({
      "Page.whip": `@import Tabs from "whippet-lang/ui/Tabs.whip"

Tabs(id="s" label="Settings" tabs={[{ id: "a", label: "A" }]})
`,
    });
    expect(problems(dir).filter((line) => !line.includes("WHIP9001"))).toEqual([]);
  });

  test("a missing or wrongly typed prop is a type error at the call", () => {
    const dir = withKit({
      "Page.whip": `@import Tabs from "whippet-lang/ui/Tabs.whip"
@import Skeleton from "whippet-lang/ui/Skeleton.whip"

Tabs(id="s" tabs={[{ id: "a", label: "A" }]})
Skeleton(shape="square")
`,
    });
    const found = problems(dir).filter((line) => line.startsWith("Page.whip"));
    expect(found.some((line) => line.includes("WHIP5") && line.includes(" 4:") && line.includes("label"))).toBe(true);
    expect(found.some((line) => line.includes("WHIP5") && line.includes(" 5:") && line.includes('"square"'))).toBe(
      true,
    );
  });
});
