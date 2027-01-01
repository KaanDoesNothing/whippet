/**
 * `whippet check` for client code (decisions 0009 and 0262): `$event` typed per event, client state, bindings
 * and `store` lines proven to name a store (WHIP5005).
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { OPTIONS, problems, project, typeProblems, TYPE_CHECK_TIMEOUT } from "./helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

/** `whippet-lang/client` for TypeScript files of a fixture project, which do not resolve the package itself. */
const CLIENT = {
  ...OPTIONS,
  paths: { "whippet-lang/client": [join(import.meta.dir, "../../src/client/store").replaceAll("\\", "/")] },
};

describe("$event", () => {
  test("has the DOM type of its event", () => {
    expect(
      typeProblems(
        '@client\n  state key = ""\n  state x = 0\n\n' +
          "input(on:keydown={key = $event.key} on:click={x = $event.clientX})\n" +
          "input(on:input={x = $event.key})\n",
      ),
    ).toEqual([
      "WHIP5001 6:28 Property 'key' does not exist on type 'InputEvent & { readonly currentTarget: HTMLInputElement; }'. (TS2339)",
    ]);
  });

  test("currentTarget is the element the handler is written on (decision 0874)", () => {
    expect(
      typeProblems(
        '@client\n  state v = ""\n  state n = 0\n\n' +
          'select(on:change={v = $event.currentTarget.value})\n  option(value="a") A\n' +
          "input(on:input={n = $event.currentTarget.valueAsNumber})\n" +
          "div(on:click={v = $event.currentTarget.value}) a\n",
      ),
    ).toEqual(["WHIP5001 8:40 Property 'value' does not exist on type 'EventTarget & HTMLDivElement'. (TS2339)"]);
  });

  test("window events with .window, custom events otherwise", () => {
    expect(
      typeProblems(
        '@client\n  state w = 0\n  state m = ""\n\n' +
          "body(on:resize.window={w = $event.timeStamp} on:toast.window={m = $event.detail.message}) a\n",
      ),
    ).toEqual([]);
  });
});

describe("client state and bindings", () => {
  test("client state has its declared type, and bound values must fit a field", () => {
    expect(
      typeProblems(
        "@client\n  state n: number | null = null\n  state o = { a: 1 }\n\n" +
          'button(on:click={n = "x"}) a\ninput(bind:value={o})\n',
      ),
    ).toEqual([
      "WHIP5001 5:18 Type 'string' is not assignable to type 'number'. (TS2322)",
      "WHIP5001 6:19 Argument of type '{ a: number; }' is not assignable to parameter of type 'string | number | null | undefined'. (TS2345)",
    ]);
  });
});

describe("store lines", () => {
  test("a store made with store(...) passes", () => {
    const files = {
      "cart.ts": `import { store } from "whippet-lang/client";\nexport const cart = store("cart", { items: [] as string[] });\n`,
    };
    const source = '@import { cart } from "./cart"\n\n@client\n  store cart\n\np {cart.items.length}\n';
    expect(problems(project({ "Test.whip": source, ...files }, CLIENT))).toEqual([]);
  });

  test("anything else is WHIP5005", () => {
    const files = { "cart.ts": "export const cart = { items: [] as string[] };\n" };
    expect(
      typeProblems('@import { cart } from "./cart"\n\n@client\n  store cart\n\np {cart.items.length}\n', files),
    ).toEqual([
      "WHIP5005 4:9 `cart` is not a store: a `store` line needs a value made with `store(...)` from whippet-lang/client.",
    ]);
  });
});

describe("transitions", () => {
  test("options are typed per built-in, and unknown names are left to WHIP3019", () => {
    const source =
      '@client\n  state open = false\n\np(show={open} transition:fly={{ y: true }}) a\np(show={open} transition:slide={{ axis: "z", durration: 1 }}) b\n';
    expect(problems(project({ "Test.whip": source }, CLIENT))).toEqual([
      "Test.whip WHIP5001 4:33 Type 'true' is not assignable to type 'TransitionLength | undefined'. (TS2322)",
      `Test.whip WHIP5001 5:35 Type '"z"' is not assignable to type '"y" | "x" | undefined'. (TS2322)`,
      "Test.whip WHIP3019 5:46 `transition:slide` has no option `durration`.",
    ]);
  });

  test("transition:use takes a defineTransition result (WHIP5006)", () => {
    const files = {
      "transitions.ts":
        'import { defineTransition } from "whippet-lang/client";\n' +
        "export const swing = defineTransition({ keyframes: [{ opacity: 0 }, {}] });\n" +
        "export const plain = { keyframes: [{ opacity: 0 }, {}] };\n",
    };
    const source =
      '@import { swing, plain } from "./transitions"\n\np(transition:use={swing}) a\np(transition:use={plain}) b\n';
    expect(problems(project({ "Test.whip": source, ...files }, CLIENT))).toEqual([
      "Test.whip WHIP5006 4:19 `plain` is not a transition: `transition:use` needs a value made with `defineTransition(...)` from whippet-lang/client.",
    ]);
  });
});
