/** `$w.selected`, which marks the option of a select bound to server state (decision 0321). */
import { describe, expect, test } from "bun:test";
import { selected } from "../../src/server/select";

describe("selected", () => {
  test("compares the bound value with the option's value as text", () => {
    expect(selected("admin", "admin")).toBe(true);
    expect(selected("admin", "staff")).toBe(false);
    expect(selected(2, "2")).toBe(true);
    expect(selected(false, "false")).toBe(true);
  });

  test("a multiple select bound to an array selects every listed option", () => {
    expect(selected(["a", "b"], "b")).toBe(true);
    expect(selected([1, 2], "2")).toBe(true);
    expect(selected(["a"], "c")).toBe(false);
  });

  test("nothing is selected for a missing value, not even an empty option", () => {
    expect(selected(null, "")).toBe(false);
    expect(selected(undefined, "")).toBe(false);
    expect(selected("", "")).toBe(true);
  });
});
