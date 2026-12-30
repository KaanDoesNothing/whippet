import { describe, expect, test } from "bun:test";
import { inlineCodeHtml, ruleDocs } from "./lint-rules";

const plugin = {
  rules: {
    "valid-key": { meta: { type: "problem", docs: { description: "Disallow the loop index in `@for` keys." } } },
    "button-has-type": {
      meta: { docs: { description: "Require a type." }, hasSuggestions: true, messages: { missing: "Add `type`." } },
    },
    "prefer-class-shorthand": { meta: { docs: { description: "Prefer shorthand." }, fixable: "code" } },
  },
  configs: {
    recommended: [{ rules: { "whippet/valid-key": "error", "whippet/button-has-type": ["warn", {}] } }],
  },
};

describe("ruleDocs", () => {
  test("reads levels from the recommended config and fixes from meta, sorted by name", () => {
    expect(ruleDocs(plugin).map(({ name, recommended, fix }) => ({ name, recommended, fix }))).toEqual([
      { name: "button-has-type", recommended: "warn", fix: "suggestion" },
      { name: "prefer-class-shorthand", recommended: "off", fix: "fix" },
      { name: "valid-key", recommended: "error", fix: "none" },
    ]);
  });

  test("keeps the type and renders descriptions and messages with code spans", () => {
    const [button, , key] = ruleDocs(plugin);
    expect(key?.type).toBe("problem");
    expect(key?.descriptionHtml).toBe("Disallow the loop index in <code>@for</code> keys.");
    expect(button?.messagesHtml).toEqual(["Add <code>type</code>."]);
  });

  test("a plugin without the expected shape fails loudly", () => {
    expect(() => ruleDocs({})).toThrow("no `rules`");
    expect(() => ruleDocs({ rules: {} })).toThrow("configs.recommended");
    expect(() => ruleDocs({ rules: { x: { meta: {} } }, configs: { recommended: [] } })).toThrow("rule x");
  });
});

test("inlineCodeHtml escapes everything but code spans", () => {
  expect(inlineCodeHtml('Use `<b>` & "q"')).toBe("Use <code>&lt;b&gt;</code> &amp; &quot;q&quot;");
});
