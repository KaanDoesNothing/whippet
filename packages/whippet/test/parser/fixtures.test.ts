import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Code } from "../../src/compiler/ast";
import { parse } from "../../src/compiler/parser";
import { compact, describe as describeDiagnostic } from "./helpers";

const dir = join(import.meta.dir, "fixtures", "admin");
const files = readdirSync(dir).filter((name) => name.endsWith(".whip"));

function read(name: string): string {
  return readFileSync(join(dir, name), "utf8");
}

function isCode(value: object): value is Code {
  return "kind" in value && value.kind === "Code";
}

/** Every `Code` node in a tree. */
function codes(value: unknown, out: Code[] = []): Code[] {
  if (Array.isArray(value)) for (const item of value) codes(item, out);
  else if (value !== null && typeof value === "object") {
    if (isCode(value)) out.push(value);
    else for (const field of Object.values(value)) codes(field, out);
  }
  return out;
}

describe("admin example", () => {
  test("all nine view files from the brief are present", () => {
    expect(files.sort()).toEqual([
      "AdminLayout.whip",
      "ColumnChart.whip",
      "Dashboard.whip",
      "Login.whip",
      "Orders.whip",
      "Settings.whip",
      "StatTile.whip",
      "StatusBadge.whip",
      "Users.whip",
    ]);
  });

  for (const name of files) {
    test(`${name} parses without diagnostics`, () => {
      expect(parse(read(name), name).diagnostics.map(describeDiagnostic)).toEqual([]);
    });

    test(`${name}: every Code line maps back to the source`, () => {
      const source = read(name);
      for (const code of codes(parse(source, name).file)) {
        code.code.split("\n").forEach((line, i) => {
          const start = code.lineStarts[i] ?? -1;
          expect(source.slice(start, start + line.length)).toBe(line);
        });
      }
    });
  }

  for (const name of ["Login.whip", "StatusBadge.whip", "Users.whip", "ColumnChart.whip"]) {
    test(`${name} syntax tree snapshot`, () => {
      expect(compact(parse(read(name), name).file)).toMatchSnapshot();
    });
  }

  test("CRLF line endings parse the same", () => {
    const source = read("Users.whip");
    const crlf = parse(source.replaceAll("\n", "\r\n"), "Users.whip");
    expect(crlf.diagnostics).toEqual([]);
    expect(crlf.file.body.map((n) => n.kind)).toEqual(parse(source, "Users.whip").file.body.map((n) => n.kind));
  });
});
