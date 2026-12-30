import { describe, expect, test } from "bun:test";
import type { Component } from "../../src/index";
import { renderPage } from "../../src/server/render";

// What Bun returns for `import Page from "./Page.whip"` when the loader is not registered.
const unloaded = "C:\\app\\views\\Page.whip" as unknown as Component<object>; // Simulates a missing loader.

describe("renderPage with a value that is not a component", () => {
  test("names the missing loader when given a .whip path", async () => {
    await expect(renderPage(unloaded, {}, {})).rejects.toThrow(
      'render() received the path "C:\\\\app\\\\views\\\\Page.whip" instead of a component: the .whip loader is not registered.',
    );
  });

  test("points at bunfig.toml and the [test] section", async () => {
    await expect(renderPage(unloaded, {}, {})).rejects.toThrow('preload = ["whippet-lang/register"]');
    await expect(renderPage(unloaded, {}, {})).rejects.toThrow("[test]");
  });

  test("checks the layout too", async () => {
    const page = (await import("../codegen/fixtures/StatTile.whip")).default as Component<object>; // Fixture props are not needed here.
    await expect(renderPage(page, { label: "a", value: "b" }, {}, { component: unloaded, props: {} })).rejects.toThrow(
      "render() layout received the path",
    );
  });

  test("gives the generic message for other values", async () => {
    const notComponent = { render: 1 } as unknown as Component<object>; // Deliberately wrong shape.
    await expect(renderPage(notComponent, {}, {})).rejects.toThrow("render() is not a Whippet component.");
  });
});
