import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import manifest from "../package.json";
import config from "../language-configuration.json";
import grammar from "../syntaxes/whip.tmLanguage.json";

const root = join(import.meta.dir, "..");

describe("the extension manifest", () => {
  test("contributes the grammar it ships, under the grammar's own scope name", async () => {
    const [contributed] = manifest.contributes.grammars;
    expect(contributed?.scopeName).toBe(grammar.scopeName);
    expect(await Bun.file(join(root, contributed?.path ?? "")).exists()).toBe(true);
  });

  test("ties .whip files to the language configuration", async () => {
    const [language] = manifest.contributes.languages;
    expect(language?.extensions).toEqual([".whip"]);
    expect(language?.id).toBe(manifest.contributes.grammars[0]?.language);
    expect(await Bun.file(join(root, language?.configuration ?? "")).exists()).toBe(true);
  });

  test("every embedded scope the manifest maps is one the grammar produces", () => {
    const text = JSON.stringify(grammar);
    for (const scope of Object.keys(manifest.contributes.grammars[0]?.embeddedLanguages ?? {})) {
      expect(text).toContain(`"${scope}"`);
    }
  });
});

describe("the language configuration", () => {
  const increase = new RegExp(config.indentationRules.increaseIndentPattern);

  test("indents after lines that take an indented block", () => {
    for (const line of [
      "@server",
      "  action save()",
      "p.",
      'p(class="x").',
      "@if x",
      "@else",
      "button(",
      "@let x = [",
    ]) {
      expect(increase.test(line)).toBe(true);
    }
  });

  test("does not indent after lines that take no block or end a sentence", () => {
    for (const line of ['@import a from "b"', "p Hello world.", "| end.", "@children"]) {
      expect(increase.test(line)).toBe(false);
    }
  });
});
