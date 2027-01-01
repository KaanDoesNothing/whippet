import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { CompletionItem, Hover, Location, TextEdit } from "vscode-languageserver/node";
import { FIXTURES, fixtureUri, positionOf, startClient, type TestClient } from "./lsp";

let client: TestClient;
const overview = await Bun.file(join(FIXTURES, "views", "Overview.whip")).text();

beforeAll(async () => {
  client = await startClient();
});

afterAll(() => {
  client.dispose();
});

function hoverText(hover: Hover | null): string {
  const contents = hover?.contents;
  return typeof contents === "object" && "value" in contents ? contents.value : "";
}

async function completion(path: string, text: string, marker: string, delta = marker.length): Promise<string[]> {
  const uri = await client.open(path, text);
  const items: CompletionItem[] = await client.connection.sendRequest("textDocument/completion", {
    textDocument: { uri },
    position: positionOf(text, marker, delta),
  });
  return items.map((item) => item.label);
}

describe("diagnostics", () => {
  test("a valid file has none", async () => {
    const uri = await client.open("views/Overview.whip");
    expect(await client.diagnostics(uri)).toEqual([]);
  });

  test("compiler errors carry their code, a link to the docs and the suggestion", async () => {
    const uri = await client.open("views/Tabs.whip", "div\n\tp Hello\n");
    const [first] = await client.diagnostics(uri);
    expect(first?.code).toBe("WHIP1001");
    expect(first?.codeDescription?.href).toBe("https://docs.example/errors/whip1001");
    expect(first?.range.start).toEqual({ line: 1, character: 0 });
    expect(first?.source).toBe("whippet");
    expect(first?.message).toContain("Indent with two spaces");
  });

  test("type errors from the shadow program are mapped to the template", async () => {
    const text = '@import StatTile from "../components/StatTile.whip"\n\nStatTile(lable="Orders" value="1")\n';
    const uri = await client.open("views/Typo.whip", text);
    const found = await client.diagnostics(uri);
    expect(found.map((d) => d.code)).toEqual(["WHIP5002"]);
    expect(found[0]?.range.start).toEqual(positionOf(text, "lable"));
    expect(found[0]?.message).toContain('Did you mean "label"?');
  });

  test("a slot the component does not render is WHIP3003 at its name (decision 0851)", async () => {
    const text = "@component Box()\n  div\n    @render footer\n\nBox\n  @slot footr\n    | F\n";
    const uri = await client.open("views/Slot.whip", text);
    const found = await client.diagnostics(uri);
    expect(found.map((d) => d.code)).toEqual(["WHIP3003"]);
    expect(found[0]?.range.start).toEqual(positionOf(text, "footr"));
    expect(found[0]?.message).toContain('Did you mean "footer"?');
  });

  test("edits are checked again at the new version", async () => {
    const text = "@props\n  count: number\n\np {count.toFixed(2)}\n";
    const uri = await client.open("views/Edited.whip", text);
    expect(await client.diagnostics(uri)).toEqual([]);
    client.change(uri, text.replace("toFixed", "toFixd"));
    const found = await client.diagnostics(uri, 2);
    expect(found.map((d) => d.code)).toEqual(["WHIP5001"]);
    expect(found[0]?.range.start).toEqual(positionOf(text, "toFixed"));
  });

  test("a change to an imported template updates its importers", async () => {
    const importer = '@import Badge from "./Badge.whip"\n\nBadge(tone="ok")\n';
    const badge = await client.open("views/Badge.whip", "@props\n  tone: string\n\nspan {tone}\n");
    await client.diagnostics(badge);
    const uri = await client.open("views/UsesBadge.whip", importer);
    expect(await client.diagnostics(uri)).toEqual([]);
    client.change(badge, "@props\n  tone: string\n  label: string\n\nspan {tone} {label}\n");
    await client.diagnostics(badge, 2);
    const found = await new Promise<string[]>((resolve) => {
      const poll = (): void => {
        void client.diagnostics(uri).then((d) => {
          if (d.length > 0) resolve(d.map((x) => String(x.code)));
          else setTimeout(poll, 10);
        });
      };
      poll();
    });
    expect(found).toEqual(["WHIP5003"]);
  });
});

describe("hover", () => {
  test("shows the type of an expression", async () => {
    const uri = await client.open("views/Overview.whip");
    const hover: Hover | null = await client.connection.sendRequest("textDocument/hover", {
      textDocument: { uri },
      position: positionOf(overview, "order.total", 7),
    });
    expect(hoverText(hover)).toContain("total: number");
    expect(hover?.range?.start).toEqual(positionOf(overview, "order.total", 6));
  });

  test("shows the type of a prop passed to a component", async () => {
    const uri = await client.open("views/Overview.whip");
    const hover: Hover | null = await client.connection.sendRequest("textDocument/hover", {
      textDocument: { uri },
      position: positionOf(overview, "StatTile(label", 10),
    });
    expect(hoverText(hover)).toContain("label: string");
  });

  test("shows a prop of @props without shadow names", async () => {
    const uri = await client.open("views/Overview.whip");
    const hover: Hover | null = await client.connection.sendRequest("textDocument/hover", {
      textDocument: { uri },
      position: positionOf(overview, "  orders:", 3),
    });
    expect(hoverText(hover).replace(/\s+/g, " ")).toContain("orders: { id: number; total: number; }[]");
    expect(hoverText(hover)).not.toContain("$$");
  });

  test("is empty on plain markup", async () => {
    const uri = await client.open("views/Overview.whip");
    const hover: Hover | null = await client.connection.sendRequest("textDocument/hover", {
      textDocument: { uri },
      position: positionOf(overview, "section.tiles", 2),
    });
    expect(hover).toBeNull();
  });
});

describe("go to definition", () => {
  async function definition(marker: string, delta: number): Promise<Location[]> {
    const uri = await client.open("views/Overview.whip");
    return client.connection.sendRequest("textDocument/definition", {
      textDocument: { uri },
      position: positionOf(overview, marker, delta),
    });
  }

  test("of a component goes to its template", async () => {
    const [found] = await definition("StatTile(", 2);
    expect(found?.uri).toBe(fixtureUri("components/StatTile.whip"));
  });

  test("of a prop in a component call goes to its line in @props", async () => {
    const [found] = await definition("StatTile(label", 10);
    expect(found?.uri).toBe(fixtureUri("components/StatTile.whip"));
    expect(found?.range).toEqual({ start: { line: 1, character: 2 }, end: { line: 1, character: 7 } });
  });

  test("of an import specifier goes to the imported template", async () => {
    const [found] = await definition("../components", 3);
    expect(found?.uri).toBe(fixtureUri("components/StatTile.whip"));
  });

  test("of a local component goes to @component", async () => {
    const [found] = await definition("Row(label", 1);
    expect(found?.uri).toBe(fixtureUri("views/Overview.whip"));
    expect(found?.range.start).toEqual(positionOf(overview, "Row(label: string)"));
  });

  test("of a loop variable goes to the @for", async () => {
    const [found] = await definition("order.total", 1);
    expect(found?.range.start).toEqual(positionOf(overview, "order in"));
  });
});

describe("completion", () => {
  test("offers directives after @", async () => {
    const labels = await completion("views/C1.whip", "div\n  @f\n", "@f");
    expect(labels).toContain("@for");
    expect(labels).toContain("@if");
    // Sections only at the top level.
    expect(labels).not.toContain("@server");
    expect(await completion("views/C2.whip", "@s\n", "@s")).toContain("@server");
  });

  test("offers elements and the components in scope at the start of a line", async () => {
    const text = '@import StatTile from "../components/StatTile.whip"\n\n@component Row()\n  li\n\nul\n  St\n';
    const labels = await completion("views/C3.whip", text, "  St");
    expect(labels).toContain("StatTile");
    expect(labels).toContain("Row");
    expect(labels).toContain("section");
  });

  test("offers HTML attributes and events in an element's attribute list", async () => {
    const labels = await completion("views/C4.whip", "input(ty)\n", "input(ty");
    expect(labels).toContain("type");
    expect(labels).toContain("placeholder");
    expect(labels).toContain("on:input");
    expect(labels).toContain("bind:value");
    expect(labels).toContain("transition:");
    expect(labels).toContain("animate:flip");
  });

  test("offers attributes on a later line of a multi-line attribute list", async () => {
    const labels = await completion("views/C5.whip", 'a(\n  href="/"\n  t\n) Home\n', "  t");
    expect(labels).toContain("target");
  });

  test("offers the props a component call has not passed yet", async () => {
    const text = '@import StatTile from "../components/StatTile.whip"\n\nStatTile(label="x" )\n';
    const labels = await completion("views/C6.whip", text, 'label="x" ');
    expect(labels.sort()).toEqual(["href", "value"]);
  });

  test("offers props for a name being typed", async () => {
    const text = '@import StatTile from "../components/StatTile.whip"\n\nStatTile(va)\n';
    const labels = await completion("views/C7.whip", text, "StatTile(va");
    expect(labels).toContain("value");
  });

  test("offers members inside an expression", async () => {
    const text = "@props\n  user: { name: string; email: string }\n\np Hi {user.}\n";
    const labels = await completion("views/C8.whip", text, "user.}", 5);
    expect(labels.sort()).toEqual(["email", "name"]);
  });

  test("offers emoji names after emoji. (decision 0510)", async () => {
    const text = '@import { emoji } from "whippet-lang/emoji"\n\np Done {emoji.}\n';
    const labels = await completion("views/C8b.whip", text, "emoji.}", 6);
    expect(labels).toContain("joy");
    expect(labels).toContain("thumbsUp");
    expect(labels).toContain("partyPopper");
  });

  test("offers t. schemas in @server", async () => {
    const text = '@server\n  state name: t. = ""\n\np {name}\n';
    const labels = await completion("views/C9.whip", text, "t.", 2);
    expect(labels).toContain("String");
    expect(labels).toContain("Object");
  });

  test("offers declaration keywords in @server", async () => {
    const labels = await completion("views/C10.whip", "@server\n  st\n\np Hi\n", "  st");
    expect(labels).toEqual(["state", "load", "action", "guard", "listen", "refresh"]);
  });

  test("offers state, store and fetch in @client", async () => {
    const labels = await completion("views/C10b.whip", "@client\n  fe\n\np Hi\n", "  fe");
    expect(labels).toEqual(["state", "store", "fetch"]);
  });

  test("offers the `children:` line in @props (decision 0690)", async () => {
    const labels = await completion("views/C10c.whip", "@props\n  ch\n\np Hi\n", "  ch");
    expect(labels).toEqual(["children"]);
  });

  test("resolves the type of a completion item", async () => {
    const text = "@props\n  user: { name: string }\n\np Hi {user.}\n";
    const uri = await client.open("views/C11.whip", text);
    const items: CompletionItem[] = await client.connection.sendRequest("textDocument/completion", {
      textDocument: { uri },
      position: positionOf(text, "user.}", 5),
    });
    const resolved: CompletionItem = await client.connection.sendRequest("completionItem/resolve", items[0]);
    expect(resolved.detail).toContain("name: string");
  });

  test("offers nothing inside a text block", async () => {
    expect(await completion("views/C12.whip", "p.\n  some text\n  mor\n", "  mor")).toEqual([]);
  });
});

describe("formatting", () => {
  async function format(text: string): Promise<TextEdit[]> {
    const uri = await client.open("views/Format.whip", text);
    return client.connection.sendRequest("textDocument/formatting", {
      textDocument: { uri },
      options: { tabSize: 4, insertSpaces: true },
    });
  }

  test("formats with the Prettier plugin", async () => {
    const edits = await format('p(  class="x" ) Hi {  name }\n');
    expect(edits.map((edit) => edit.newText)).toEqual(['p(class="x") Hi {name}\n']);
  });

  test("leaves a formatted file alone", async () => {
    expect(await format('p(class="x") Hi\n')).toEqual([]);
  });

  test("refuses a file that does not parse", async () => {
    expect(await format("div\n\tp Hello\n")).toEqual([]);
  });
});
