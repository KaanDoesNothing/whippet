/**
 * Lints the admin example from the brief with the recommended config, plus every core rule that
 * `eslint:recommended` turns on, so core rules run inside expressions and actions on real code.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import js from "@eslint/js";
import { Linter } from "eslint";
import whippet from "../src";

const VIEWS = join(import.meta.dir, "../../../examples/admin/views");

function whipFiles(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) return whipFiles(dir, path);
    return entry.name.endsWith(".whip") ? [path] : [];
  });
}

describe("admin example", () => {
  const linter = new Linter();
  const config: Linter.Config[] = [
    ...whippet.configs.recommended,
    { files: ["**/*.whip"], rules: js.configs.recommended.rules },
  ];
  const files = whipFiles(VIEWS);

  test("finds every view", () => {
    expect(files.length).toBeGreaterThanOrEqual(9);
  });

  for (const file of files) {
    test(`${file} is clean`, () => {
      const messages = linter.verify(readFileSync(join(VIEWS, file), "utf8"), config, file);
      expect(messages.map((m) => `${m.line}:${m.column} ${m.ruleId ?? "fatal"} ${m.message}`)).toEqual([]);
    });
  }
});
