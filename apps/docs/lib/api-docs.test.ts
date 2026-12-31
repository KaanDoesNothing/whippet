import { describe, expect, test } from "bun:test";
import { apiReference, optionsReference, type ApiOption } from "./api-docs";
import { apiEntries } from "./api-pages";

// One TypeScript program over every entry point takes a few seconds to build.
const TIMEOUT = 60_000;

describe("apiReference", () => {
  test(
    "every public export of every entry point has TSDoc and an @example",
    () => {
      // apiReference throws, listing each one, when an export lacks either.
      const modules = apiReference();
      const missing = modules.flatMap((module) =>
        module.members
          .filter((member) => member.doc === "" || member.examples.length === 0)
          .map((member) => `${module.specifier}: ${member.name}`),
      );
      expect(missing).toEqual([]);
      expect(modules.map((module) => module.specifier)).toEqual(apiEntries().map((entry) => entry.specifier));
    },
    TIMEOUT,
  );

  test("covers whippet-lang's exports map and the companion packages", () => {
    const specifiers = apiEntries().map((entry) => entry.specifier);
    expect(specifiers).toContain("whippet-lang");
    expect(specifiers).toContain("whippet-lang/elysia");
    expect(specifiers).toContain("eslint-plugin-whippet");
    expect(specifiers).toContain("prettier-plugin-whippet");
    expect(specifiers).toContain("whippet-lang-oauth");
    // Generated code imports the runtime; applications never do (decision 0003).
    expect(specifiers).not.toContain("whippet-lang/runtime");
  });

  test(
    "every key of whippet.config.ts, nested ones included, has TSDoc for the options page",
    () => {
      const undocumented = (options: readonly ApiOption[], prefix: string): string[] =>
        options.flatMap((option) => {
          const path = prefix === "" ? option.name : `${prefix}.${option.name}`;
          return [...(option.doc === "" ? [path] : []), ...undocumented(option.children, path)];
        });
      expect(undocumented(optionsReference(), "")).toEqual([]);
    },
    TIMEOUT,
  );
});
