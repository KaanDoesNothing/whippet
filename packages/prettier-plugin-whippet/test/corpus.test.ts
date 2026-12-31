/**
 * Every `.whip` file in the repository: formatting is idempotent and keeps the meaning, and files with parse
 * errors are refused rather than rewritten.
 */
import { describe, expect, test } from "bun:test";
import { WhippetSyntaxError } from "../src/index";
import { expectSameMeaning, format, parses, repositoryFiles } from "./helpers";

const files = repositoryFiles();

describe("repository .whip files", () => {
  test("the corpus covers the fixtures, the examples, the UI kit, the starter templates and the docs", () => {
    const paths = files.map(([path]) => path);
    expect(paths.some((p) => p.startsWith("examples/admin/views/"))).toBe(true);
    expect(paths.some((p) => p.startsWith("apps/docs/src/"))).toBe(true);
    expect(paths.some((p) => p.startsWith("packages/whippet/test/"))).toBe(true);
    // Decision 0590: the kit's long handlers, every example and the `create-whippet` templates.
    expect(paths.some((p) => p.startsWith("packages/whippet/src/ui/components/"))).toBe(true);
    expect(paths.some((p) => p.startsWith("packages/create-whippet/templates/"))).toBe(true);
    for (const example of ["todo", "helpers", "ui", "site", "navigation", "realtime"]) {
      expect(paths.some((p) => p.startsWith(`examples/${example}/`))).toBe(true);
    }
  });

  for (const [path, text] of files) {
    if (parses(text)) {
      test(`${path}: formatting twice changes nothing and keeps the meaning`, async () => {
        const once = await format(text, { filepath: path });
        expect(await format(once, { filepath: path })).toBe(once);
        expect(parses(once)).toBe(true);
        await expectSameMeaning(text, once, path.split("/").pop());
      });
    } else {
      test(`${path}: has errors, so it is refused`, async () => {
        await expect(format(text, { filepath: path })).rejects.toBeInstanceOf(WhippetSyntaxError);
      });
    }
  }
});

describe("the admin example", () => {
  test("is already in canonical style, except one line one column over the print width", async () => {
    const changed: string[] = [];
    for (const [path, text] of files.filter(([p]) => p.startsWith("examples/admin/views/"))) {
      if ((await format(text, { filepath: path })) !== text) changed.push(path);
    }
    // Settings.whip has a 121-column `input(...)` line, which breaks at a print width of 120.
    expect(changed).toEqual(["examples/admin/views/Settings.whip"]);
  });
});
