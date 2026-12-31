/**
 * `whippet check` on live components (decision 0171): state, loads and actions in scope with their types,
 * `errors` with the keys of `fail()`, `pending()` limited to the component's actions, typed bindings, and a
 * live component inside another one (WHIP5004).
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { problems, project, TYPE_CHECK_TIMEOUT } from "./helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

const COUNTER = `@props
  start: number = 0

@server
  state count: t.Integer() = start
  state label = "Count"
  load double = count * 2

  action add(by: t.Integer({ minimum: 1 }))
    if (by > 10) return fail({ by: "Too much." })
    count += by

button(type="button" disabled={pending(add)} on:click={add(1)}) {label}: {count}, {double}
@if errors.by
  p {errors.by}
`;

describe("a live component", () => {
  test("type-checks state, loads, actions, errors and pending without errors", () => {
    expect(problems(project({ "Counter.whip": COUNTER }))).toEqual([]);
  });

  test("errors has exactly the keys of fail()", () => {
    const source = COUNTER.replace("@if errors.by", "@if errors.byy");
    expect(problems(project({ "Counter.whip": source }))).toEqual([
      "Counter.whip WHIP5001 14:12 Property 'byy' does not exist on type 'Readonly<Partial<Record<\"by\", string>>>'. (TS2339)",
    ]);
  });

  test("an action is called with arguments of its schema types", () => {
    const source = COUNTER.replace("on:click={add(1)}", 'on:click={add("1")}');
    const found = problems(project({ "Counter.whip": source }));
    expect(found).toHaveLength(1);
    expect(found[0]).toStartWith("Counter.whip WHIP5001 13:60 Argument of type 'string' is not assignable");
  });

  test("a bound value must be text, a number, or for checked a boolean", () => {
    const source = `@server
  state tags: t.Array(t.String()) = []
  state done: t.Boolean() = false

input(bind:value={tags})
input(type="checkbox" bind:checked={done})
`;
    const found = problems(project({ "Tags.whip": source }));
    expect(found).toHaveLength(1);
    expect(found[0]).toStartWith("Tags.whip WHIP5001 5:19 Argument of type 'string[]' is not assignable");
  });

  test("a live component inside a live component is WHIP5004 at the call", () => {
    const outer = `@import Counter from "./Counter.whip"

@server
  state open = true

section
  Counter(start={1})
`;
    expect(problems(project({ "Counter.whip": COUNTER, "Outer.whip": outer }))).toEqual([
      "Outer.whip WHIP5004 7:3 Counter is a live component, and a live component cannot render another one.",
    ]);
  });

  test("a live component may be rendered by a static one", () => {
    const page = `@import Counter from "./Counter.whip"

main
  Counter(start={1})
`;
    expect(problems(project({ "Counter.whip": COUNTER, "Page.whip": page }))).toEqual([]);
  });
});
