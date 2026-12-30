import { describe, expect, test } from "bun:test";
import { mapSourceOffset } from "../../src/check/lsp-map";
import { mapShadowOffset, shadow } from "../../src/compiler/shadow";
import { parse } from "../../src/compiler/parser";

const source = `@import StatTile from "./StatTile.whip"

@props
  user: { name: string }

StatTile(label={user.name})
p Hello
`;
const { mappings, code } = shadow(parse(source, "Page.whip").file, source, { filename: "Page.whip" });

describe("mapSourceOffset", () => {
  test("maps embedded code character for character and back", () => {
    const offset = source.indexOf("user.name") + 5;
    const found = mapSourceOffset(mappings, offset);
    expect(code.slice(found?.offset ?? 0, (found?.offset ?? 0) + 4)).toBe("name");
    expect(mapShadowOffset(mappings, found?.offset ?? 0)).toBe(offset);
  });

  test("prefers the copy that holds the offset over one it only touches", () => {
    // The cursor right after `user` in `@props` touches the end of the name; the name is still found.
    const offset = source.indexOf("user:") + 4;
    const found = mapSourceOffset(mappings, offset);
    expect(code.slice((found?.offset ?? 0) - 4, found?.offset)).toBe("user");
  });

  test("prefers a one-to-one copy of a component name over the braces that stand for it", () => {
    const offset = source.indexOf("StatTile(") + 1;
    const found = mapSourceOffset(mappings, offset);
    expect(code.slice((found?.offset ?? 0) - 1, (found?.offset ?? 0) + 7)).toBe("StatTile");
    expect(found?.mapping.role.kind).toBe("code");
  });

  test("a prop name in a component call maps to its key", () => {
    const found = mapSourceOffset(mappings, source.indexOf("label"));
    expect(found?.mapping.role).toEqual({ kind: "props", component: "StatTile" });
    expect(code.slice(found?.offset ?? 0, (found?.offset ?? 0) + 5)).toBe("label");
  });

  test("plain markup maps to nothing", () => {
    expect(mapSourceOffset(mappings, source.indexOf("Hello"))).toBeNull();
  });
});
