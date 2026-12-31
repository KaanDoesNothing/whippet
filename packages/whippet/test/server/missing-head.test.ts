/**
 * The development warning for a live or client component on a page without `@whippetHead` (decision 0485), and
 * components rendered by value in the client bundle (decision 0486).
 */
import { describe, expect, test } from "bun:test";
import { reachableIds } from "../../src/client/bundle";
import { component, renderComponent } from "../../src/server/component";
import { head, renderWithHead, useLiveRuntime, warnMissingHead, type PageStyles } from "../../src/server/head";
import type { StyleNode } from "../../src/server/styles";

function stylesWith(missing: (string | null)[]): PageStyles {
  return {
    head: () => Promise.resolve(""),
    live: () => Promise.resolve("<script></script>"),
    missingHead: (page) => void missing.push(page),
  };
}

describe("a page without @whippetHead", () => {
  test("with a live component, development is told which page", async () => {
    const missing: (string | null)[] = [];
    const html = await renderWithHead([], "/app/pages/todos.whip", stylesWith(missing), () => {
      useLiveRuntime();
      return Promise.resolve("<div>todos</div>");
    });
    expect(html).toBe("<div>todos</div>");
    expect(missing).toEqual(["/app/pages/todos.whip"]);
  });

  test("with a client component too, but not with plain HTML or with the marker", async () => {
    const missing: (string | null)[] = [];
    const styles = stylesWith(missing);
    await renderWithHead([], "a", styles, () => Promise.resolve('<div data-w-client="x"></div>'));
    await renderWithHead([], "b", styles, () => Promise.resolve("<p>plain</p>"));
    await renderWithHead([], "c", styles, () => {
      useLiveRuntime();
      return Promise.resolve(`<head>${head()}</head><div></div>`);
    });
    expect(missing).toEqual(["a"]);
  });

  test("warnMissingHead says what to do, once per page", () => {
    const messages: string[] = [];
    const page = `/app/pages/${crypto.randomUUID()}.whip`;
    warnMissingHead(page, (message) => messages.push(message));
    warnMissingHead(page, (message) => messages.push(message));
    warnMissingHead(`${page}.other`, (message) => messages.push(message));
    expect(messages).toHaveLength(2);
    expect(messages[0]).toBe(
      `whippet: ${page} renders a live or client component, but neither it nor its layouts write @whippetHead, so ` +
        "the browser runtime is not linked and the component does nothing. Add @whippetHead inside head, usually " +
        "in app/pages/_layout.whip.",
    );
    expect(messages[1]).toStartWith(`whippet: ${page}.other renders`);
  });
});

describe("components rendered by value (decision 0486)", () => {
  test("reach the client bundle although no static import leads to them", async () => {
    const island = component({ name: "Island", id: "app/components/Island", render: () => Promise.resolve("") });
    const body = component({
      name: "Body",
      id: "app/content/docs/intro",
      styles: { uses: () => [island] } as unknown as StyleNode, // only `uses` is read by reachableIds
      render: () => Promise.resolve('<div data-w-client="app/components/Island"></div>'),
    });
    const page = component({ name: "Page", id: "app/pages/[...slug]", render: () => Promise.resolve("") });
    let asked = new Set<string>();
    const styles: PageStyles = {
      head: () => Promise.resolve(""),
      client: (roots) => {
        asked = reachableIds(roots);
        return Promise.resolve("<script></script>");
      },
    };
    const html = await renderWithHead([page], "page", styles, async () => {
      const inner = await renderComponent(body, {}, {}, "Body");
      return `<head>${head()}</head>${inner}`;
    });
    expect(html).toContain("<script></script>");
    expect([...asked].sort()).toEqual(["app/components/Island", "app/content/docs/intro", "app/pages/[...slug]"]);
  });
});
