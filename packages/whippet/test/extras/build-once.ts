/**
 * One "build" of the extras fixture, in a process of its own: renders the home page and writes the generated files
 * as prerendering does. `deterministic.test.ts` runs it twice, from two copies of the fixture, and compares.
 */
import { Elysia } from "elysia";
import { whippet } from "../../src/elysia";
import { writeExtrasFiles } from "../../src/extras";

const [root = "", out = "", font = ""] = process.argv.slice(2);
const app = new Elysia().use(
  whippet({
    secret: "x".repeat(32),
    production: true,
    root,
    pages: "app/pages",
    site: { url: "https://example.com" },
    colorMode: true,
    fonts: { families: [{ name: "Test Sans", source: "local" }] },
    og: { template: "app/og/Card.whip", fonts: [font] },
  }),
);
const page = await (await app.handle(new Request("http://localhost/"))).text();
await Bun.write(`${out}/index.html`, page);
await writeExtrasFiles((request) => app.handle(request), out, true);
