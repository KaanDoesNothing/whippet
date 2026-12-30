import { describe, expect, test } from "bun:test";
import {
  AttrText,
  attr,
  children,
  classAttr,
  component,
  isComponent,
  raw,
  renderComponent,
  slot,
  str,
  text,
  type RenderContext,
} from "../../src/server/runtime";

const context = (overrides: Partial<RenderContext> = {}): RenderContext => ({
  children: null,
  slots: {},
  context: undefined,
  ...overrides,
});

describe("components", () => {
  const Hello = component<{ name: string }>({
    name: "Hello",
    id: "views/Hello",
    render: async (props, ctx) => `<p>${props.name}${await children(ctx)}${String(ctx.context)}</p>`,
  });

  test("render fills in missing options", async () => {
    expect(Hello.name).toBe("Hello");
    expect(Hello.id).toBe("views/Hello");
    expect(await Hello.render({ name: "Ada" })).toBe("<p>Adaundefined</p>");
    expect(await Hello.render({ name: "Ada" }, { children: () => Promise.resolve("!"), context: 1 })).toBe(
      "<p>Ada!1</p>",
    );
  });

  test("components are frozen and recognizable", () => {
    expect(Object.isFrozen(Hello)).toBe(true);
    expect(isComponent(Hello)).toBe(true);
    expect(isComponent({ name: "x", render: () => "" })).toBe(false);
    expect(isComponent(null)).toBe(false);
    expect(isComponent("Hello")).toBe(false);
  });

  test("renderComponent rejects values that are not components", async () => {
    expect(await renderComponent(Hello, { name: "B" }, {}, "Hello")).toBe("<p>Bundefined</p>");
    await expect(renderComponent(() => "", {}, {}, "Card")).rejects.toThrow(
      "Card is not a Whippet component. Import it from a .whip file.",
    );
  });
});

describe("slots and children", () => {
  test("missing content renders nothing", async () => {
    expect(await children(context())).toBe("");
    expect(await slot(context(), "footer")).toBe("");
  });

  test("only own slot keys count", async () => {
    expect(await slot(context(), "constructor")).toBe("");
    expect(await slot(context(), "__proto__")).toBe("");
    expect(await slot(context({ slots: { footer: () => Promise.resolve("f") } }), "footer")).toBe("f");
  });
});

describe("small helpers", () => {
  test("raw and str", () => {
    expect(raw("<b>")).toBe("<b>");
    expect(raw(null)).toBe("");
    expect(str(undefined)).toBe("");
    expect(str(3)).toBe("3");
  });

  test("text keeps literal HTML and escapes values", () => {
    const value = text(["a &amp; ", ""], ["<b>"]);
    expect(value).toBeInstanceOf(AttrText);
    expect(value.html).toBe("a &amp; &lt;b&gt;");
    expect(value.value).toBe("a & <b>");
    expect(value.literal).toBe(false);
    expect(text([], []).html).toBe("");
  });

  test("attr writes numbers and objects as text", () => {
    expect(attr("value", 0)).toBe(` value="0"`);
    expect(attr("value", { toString: () => "x" })).toBe(` value="x"`);
    expect(attr("aria-label", text(["", ""], [null]))).toBe(` aria-label=""`);
  });

  test("classAttr skips empty, boolean and missing parts", () => {
    expect(classAttr("", [null, undefined, true, false, "", "  "])).toBe("");
    expect(classAttr("a", [" b ", 0, text(["c", ""], ["d"])])).toBe(` class="a b 0 cd"`);
  });
});
