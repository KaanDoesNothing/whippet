/** Compound components (decision 0690): the `children:` line keeps its place, and `@children expr` its expression. */
import { describe, expect, test } from "bun:test";
import { format } from "./helpers";

describe("compound components", () => {
  test("prints `children:` with one space around each bar, in its place among the props", async () => {
    const source =
      '@import A from "./A.whip"\n@import B from "./B.whip"\n\n@props\n  label: string\n  children:   A|B\n  ...attrs\n\np\n';
    expect(await format(source)).toBe(
      '@import A from "./A.whip"\n@import B from "./B.whip"\n\n@props\n  label: string\n  children: A | B\n  ...attrs\n\np\n',
    );
  });

  test("formats the expression of `@children expr` and leaves plain `@children` alone", async () => {
    const source = "ul\n  @for part in children\n    li\n      @children   part .content\n  @children\n";
    expect(await format(source)).toBe(
      "ul\n  @for part in children\n    li\n      @children part.content\n  @children\n",
    );
  });
});
