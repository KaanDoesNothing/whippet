/**
 * A RuleTester for `.whip` code under `bun test`. RuleTester calls `describe` and `it`, which bun provides.
 */
import { describe, it } from "bun:test";
import { RuleTester } from "eslint";
import { parser } from "../src/parser";

RuleTester.describe = describe;
RuleTester.it = it;
// Looked up lazily: under CI, bun throws as soon as `it.only` is read, even if no case uses `only`.
RuleTester.itOnly = (name: string, fn: () => void) => {
  it.only(name, fn);
};

/**
 * A tester whose cases parse as `.whip` files.
 *
 * @example
 * ```ts
 * whipTester().run("img-has-alt", rules["img-has-alt"], { valid: ['img(src="a.png" alt="A")'], invalid: [] });
 * ```
 */
export function whipTester(): RuleTester {
  return new RuleTester({ languageOptions: { parser } });
}
