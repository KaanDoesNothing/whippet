/**
 * `_headers` for static hosts (decision 0785): the site-wide headers of the app's answer, and the author's own file
 * kept.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { headersFileText, writeHeadersFile } from "../../src/prerender/headers-file";
import { removeProject, tempProject } from "../cli/helpers";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
});

describe("headersFileText", () => {
  test("one block for every path with the site-wide headers only", () => {
    const text = headersFileText(
      new Headers({
        "content-security-policy": "default-src 'self'",
        "x-robots-tag": "noindex, nofollow",
        etag: "W/1",
        "content-type": "text/html",
      }),
    );
    expect(text).toEndWith("/*\n  content-security-policy: default-src 'self'\n  x-robots-tag: noindex, nofollow\n");
    expect(text).not.toContain("etag");
  });

  test("null without any", () => {
    expect(headersFileText(new Headers({ etag: "W/1" }))).toBeNull();
  });
});

describe("writeHeadersFile", () => {
  const handle = (headers: Record<string, string>) => (request: Request) => {
    expect(new URL(request.url).pathname).toBe("/__whippet.not-found");
    return Promise.resolve(new Response("missing", { status: 404, headers }));
  };

  test("writes the answer's headers", async () => {
    const root = tempProject({});
    roots.push(root);
    expect(await writeHeadersFile(handle({ "x-frame-options": "DENY" }), root)).toBe(true);
    expect(readFileSync(join(root, "_headers"), "utf8")).toEndWith("/*\n  x-frame-options: DENY\n");
  });

  test("keeps the author's file and writes nothing without headers", async () => {
    const root = tempProject({ _headers: "/*\n  x-mine: 1\n" });
    roots.push(root);
    expect(await writeHeadersFile(handle({ "x-frame-options": "DENY" }), root)).toBe(false);
    expect(readFileSync(join(root, "_headers"), "utf8")).toBe("/*\n  x-mine: 1\n");
    const empty = tempProject({});
    roots.push(empty);
    expect(await writeHeadersFile(handle({}), empty)).toBe(false);
  });
});
