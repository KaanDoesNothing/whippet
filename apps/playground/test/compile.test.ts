/**
 * The playground's compile step and preview store (decision 0337): what it shows for good and broken templates, and
 * what it refuses to preview.
 */
import { describe, expect, test } from "bun:test";
import { playgroundCompile } from "../app/compile";
import { MAX_SOURCE } from "../app/limits";
import { previewModule, previewPage } from "../app/preview";

describe("playgroundCompile", () => {
  test("a template: no messages, a tree, the module, and a stored preview that imports the served runtime", () => {
    const result = playgroundCompile("p Hello {1 + 1}");
    expect(result.messages).toBe("");
    expect(result.tree).toBe('File\n  Element name="p"\n    Text source="inline" content="Hello {1 + 1}"');
    expect(result.code).toContain("$w.escape((1 + 1))");
    expect(result.client).toBeNull();
    if (result.preview.id === null) throw new Error(result.preview.reason);
    const module = previewModule(result.preview.id);
    expect(module).toContain('from "/api/preview/runtime"');
    expect(module).not.toContain("whippet-lang/runtime");
    // Types are gone: the frame runs plain JavaScript.
    expect(module).not.toContain("type $Props");
  });

  test("errors: the compiler's messages with code frames, a tree from the recovering parser, no code", () => {
    const result = playgroundCompile("ul\n\tli One\n  li(href=x) Two");
    expect(result.errors).toBeGreaterThan(0);
    expect(result.messages).toContain("WHIP1001");
    expect(result.messages).toContain("Playground.whip:2:1");
    expect(result.tree).toContain('Element name="ul"');
    expect(result.code).toBe("");
    expect(result.preview).toEqual({ id: null, reason: "Fix the errors to see the HTML." });
  });

  test("browser code is shown; live components, pages and imports are not previewed", () => {
    expect(playgroundCompile('@client\n  state n = 0\n\nbutton(type="button" on:click={n++}) {n}').client).toContain(
      "fns",
    );
    expect(playgroundCompile("@server\n  state n = 0\n\np {n}").preview.id).toBeNull();
    expect(playgroundCompile('@import { x } from "./x"\n\np {x}').preview).toEqual({
      id: null,
      reason: "The preview renders templates on their own, and this one imports ./x.",
    });
  });

  test("refuses a template over the limit", () => {
    expect(() => playgroundCompile("p".repeat(MAX_SOURCE + 1))).toThrow("at most 8000 characters");
  });
});

describe("previewPage", () => {
  test("is sandboxed, framed only by the playground, and allows only its own script", async () => {
    const result = playgroundCompile("p Hi");
    if (result.preview.id === null) throw new Error(result.preview.reason);
    const response = previewPage(result.preview.id, "http://localhost:4322");
    const policy = response.headers.get("content-security-policy") ?? "";
    expect(policy).toStartWith("sandbox allow-scripts; default-src 'none'; script-src http://localhost:4322 'sha256-");
    expect(policy).toContain("frame-ancestors http://localhost:4322");
    expect(await response.text()).toContain(`content="/api/preview/module/${result.preview.id}"`);
  });

  test("an unknown or malformed id is a 404", () => {
    expect(previewPage("0123456789abcdef", "http://x").status).toBe(404);
    expect(previewModule("../../etc/passwd")).toBeNull();
  });
});
