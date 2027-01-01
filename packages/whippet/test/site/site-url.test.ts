/**
 * `siteUrl(path)` from `whippet-lang/app` (decision 0902): absolute links where there is no request, from the
 * config's `site.url`, and an error in production without one.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { siteUrl } from "../../src/app";
import { whippet } from "../../src/elysia";
import { configureSite } from "../../src/router/site-url";

const SECRET = "s".repeat(32);
const port = Bun.env.PORT;
afterEach(() => {
  configureSite(null);
  if (port === undefined) Reflect.deleteProperty(Bun.env, "PORT");
  else Bun.env.PORT = port;
});

describe("siteUrl", () => {
  test("joins the path to site.url, keeping a base path", () => {
    configureSite({ url: "https://example.com", production: true });
    expect(siteUrl("/issues/42")).toBe("https://example.com/issues/42");
    expect(siteUrl("issues?tab=open")).toBe("https://example.com/issues?tab=open");
    configureSite({ url: "https://example.com/tracker", production: true });
    expect(siteUrl("/")).toBe("https://example.com/tracker/");
  });

  test("the plugin records site.url as it starts, without a trailing slash", () => {
    whippet({ secret: SECRET, site: { url: "https://acme.test/" }, production: true });
    expect(siteUrl("/a")).toBe("https://acme.test/a");
  });

  test("without site.url: localhost in development and tests, an error in production", () => {
    Bun.env.PORT = "4000";
    expect(siteUrl("/a")).toBe("http://localhost:4000/a");
    whippet({ secret: SECRET, production: false });
    expect(siteUrl("/b")).toBe("http://localhost:4000/b");
    Reflect.deleteProperty(Bun.env, "PORT");
    expect(siteUrl("/c")).toBe("http://localhost:3000/c");
    whippet({ secret: SECRET, production: true });
    expect(() => siteUrl("/d")).toThrow(
      'siteUrl("/d"): whippet.config.ts has no `site.url`, so there is no address for an absolute link in production.',
    );
  });
});
