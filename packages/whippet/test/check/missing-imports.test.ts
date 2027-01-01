/**
 * A relative `.whip` or `.md` import of a file that does not exist is TS2307 (decision 0885): TypeScript would
 * otherwise fall back to the `*.whip` wildcard module and accept it.
 */
import { expect, setDefaultTimeout, test } from "bun:test";
import { problems, project, TYPE_CHECK_TIMEOUT } from "./helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

test("missing components and Markdown files are reported, in .whip and .ts files", () => {
  const dir = project({
    "Page.whip": '@import Card from "./Card.whip"\n@import Gone from "./parts/Gone.whip"\n\nCard\nGone\n',
    "Card.whip": "p card\n",
    "main.ts": 'import Card from "./Card.whip";\nimport About from "./about.md";\nexport { Card, About };\n',
  });
  expect(problems(dir).filter((line) => !line.includes("WHIP9001"))).toEqual([
    "Page.whip WHIP5001 2:1 Cannot find module './parts/Gone.whip' or its corresponding type declarations. (TS2307)",
    "main.ts WHIP5001 2:19 Cannot find module './about.md' or its corresponding type declarations. (TS2307)",
  ]);
});
