/**
 * Browser-safe imports (decision 0511): functions of `whippet-lang/client` and `whippet-lang/format` may be called in
 * browser code, stay as written there, and the client module imports them; other imports keep WHIP3010.
 */
import { describe, expect, test } from "bun:test";
import { compile } from "../../src/compiler/index";
import { fileNames } from "../../src/compiler/live/names";
import { parse } from "../../src/compiler/parser";

const SOURCE = `@import { toast, confirm, copy, clock, colorMode } from "whippet-lang/client"
@import { relativeTime } from "whippet-lang/format"
@import type { ToastTone } from "whippet-lang/client"
@import { slugify } from "../lib/text"

@props
  created: number
  url: string

@client
  store clock
  store colorMode
  state n = 0

div
  button(type="button" on:click={toast("Saved", { tone: "success" })}) Save
  button(type="button" on:click={if (await confirm("Sure?")) n += 1}) Go
  button(type="button" on:click={copy(url)}) Copy
  time {relativeTime(created, { now: clock.now })}
  p {relativeTime(created)}
`;

describe("browser-safe imports", () => {
  test("are their own kind of name, apart from stores and type imports", () => {
    const names = fileNames(parse(SOURCE, "X.whip").file);
    expect([...names.browser].sort()).toEqual(["confirm", "copy", "relativeTime", "toast"]);
    expect([...names.stores].sort()).toEqual(["clock", "colorMode"]);
  });

  test("are called as written in handlers and browser values, and imported by the client module", () => {
    const result = compile(SOURCE, { filename: "app/components/X.whip", id: "app/components/X" });
    expect(result.diagnostics).toEqual([]);
    const client = "client" in result ? result.client : "";
    expect(client).toContain('import { toast, confirm, copy, clock, colorMode } from "whippet-lang/client";');
    expect(client).toContain('import { relativeTime } from "whippet-lang/format";');
    expect(client).not.toContain("../lib/text");
    expect(client).toContain('toast("Saved", { tone: "success" })');
    expect(client).toContain('if (await confirm("Sure?")) $$s.state.n += 1');
    expect(client).toContain('copy($$s.cap("url"))');
    expect(client).toContain('relativeTime($$s.cap("created"), { now: $$s.stores.clock.now })');
    // Without client values the text is the server's alone.
    expect(client.match(/relativeTime\(/g)).toHaveLength(1);
  });

  test("other imports still cannot be called in handlers", () => {
    const source = '@import { slugify } from "../lib/text"\n\nbutton(on:click={slugify("x")}) Go\n';
    const result = compile(source, { filename: "app/X.whip", id: "app/X" });
    expect(result.diagnostics.map((d) => d.code)).toEqual(["WHIP3010"]);
  });

  test("a helper named like an action is not taken for a misspelled action", () => {
    const source = `@import { share } from "whippet-lang/client"

@server
  state n = 0
  // eslint-disable-next-line whippet/require-guard -- test
  action shar()
    n += 1

button(type="button" on:click={share({ url: "x" })}) Share
`;
    const result = compile(source, { filename: "app/X.whip", id: "app/X" });
    expect(result.diagnostics).toEqual([]);
  });
});
