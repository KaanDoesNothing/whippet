import { describe, expect, test } from "bun:test";
import { component } from "../../src/server/component";
import { head, inlineStyles, renderWithHead } from "../../src/server/head";
import { renderPage } from "../../src/server/render";
import { collectStyles, orderStyles, styleElement, stylesheet } from "../../src/server/styles";
import type { Context } from "../../src/index";

const make = (id: string, css: string | null, uses: () => readonly unknown[] = () => [], html = `<i>${id}</i>`) =>
  component<Record<string, never>>({
    name: id,
    id,
    styles: { css, uses },
    render: () => Promise.resolve(html),
  });

describe("collectStyles", () => {
  test("imports come before the component, every node once, in root order", () => {
    const reset = stylesheet("reset.css", "*{}");
    const button = make("Button", ".b{}", () => [reset]);
    const card = make("Card", ".c{}", () => [button, reset]);
    const layout = make("Layout", ".l{}", () => [reset, card]);
    const page = make("Page", ".p{}", () => [card, button, "not a component", null]);
    expect(collectStyles([layout, page]).map((style) => style.id)).toEqual([
      "reset.css",
      "Button",
      "Card",
      "Layout",
      "Page",
    ]);
  });

  test("cycles end, and values without styles are skipped", () => {
    let b: unknown = null;
    const a = make("A", ".a{}", () => [b]);
    b = make("B", null, () => [a]);
    const plain = component({ name: "P", id: "P", render: () => Promise.resolve("") });
    expect(
      collectStyles([b, plain, { id: "x", styles: { css: 1, uses: () => [] } }, { id: "y", styles: null }]),
    ).toEqual([{ id: "A", css: ".a{}" }]);
  });

  test("orderStyles works on any graph", () => {
    const graph: Record<string, { css: string | null; uses: string[] }> = {
      page: { css: "p", uses: ["card", "missing"] },
      card: { css: "", uses: ["page"] },
    };
    const order = orderStyles(
      ["page"],
      (n) => n,
      (n) => graph[n]?.css ?? null,
      (n) => graph[n]?.uses ?? [],
    );
    expect(order).toEqual([{ id: "page", css: "p" }]);
  });
});

describe("head", () => {
  test("is empty outside a page renderer", () => {
    expect(head()).toBe("");
  });

  test("styleElement escapes </style and skips empty CSS", () => {
    expect(styleElement("a::after { content: '</STYLE>' }")).toBe("<style>a::after { content: '<\\/STYLE>' }</style>");
    expect(styleElement("")).toBe("");
    expect(inlineStyles([make("A", null)])).toBe("");
  });

  test("renderWithHead fills the first @whippetHead only, and leaves pages without one alone", async () => {
    const page = make("Page", ".p{}");
    const html = await renderWithHead([page], null, undefined, () =>
      Promise.resolve(`<head>${head()}</head>${head()}`),
    );
    expect(html).toBe("<head><style>.p{}</style></head>");
    expect(await renderWithHead([page], null, undefined, () => Promise.resolve("<p>no head</p>"))).toBe(
      "<p>no head</p>",
    );
    const custom = await renderWithHead(
      [page],
      "page.whip",
      { head: (roots, file) => Promise.resolve(`${String(roots.length)}:${String(file)}`) },
      () => Promise.resolve(head()),
    );
    expect(custom).toBe("1:page.whip");
  });

  test("renderPage collects the styles of the page and its layout", async () => {
    const layout = component<{ title: string }>({
      name: "Layout",
      id: "Layout",
      styles: { css: ".l{}", uses: () => [] },
      render: async (props, ctx) =>
        `<head>${head()}</head><h1>${props.title}</h1>${ctx.children ? await ctx.children() : ""}`,
    });
    const page = make("Page", ".p{}");
    const context = Object.create(null) as Context;
    expect(await renderPage(page, {}, context, { component: layout, props: { title: "T" } })).toBe(
      "<head><style>.l{}\n.p{}</style></head><h1>T</h1><i>Page</i>",
    );
  });
});
