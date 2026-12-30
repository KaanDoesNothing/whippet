import { describe, expect, test } from "bun:test";
import { afterEach } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEV_EVENTS_PATH,
  DEV_SCRIPT,
  DEV_SCRIPT_PATH,
  DEV_SCRIPT_TAG,
  injectDevScript,
  isHtmlResponse,
} from "../../src/cli/dev-client";
import { overlayPage } from "../../src/cli/overlay";
import { isWatched, watchProject } from "../../src/cli/watch";
import { removeProject, tempProject, until } from "./helpers";

describe("injectDevScript", () => {
  test("goes before the last </body>, any case", () => {
    expect(injectDevScript("<html><BODY><p>x</p></BODY></html>")).toBe(
      `<html><BODY><p>x</p>${DEV_SCRIPT_TAG}</BODY></html>`,
    );
    expect(injectDevScript("<body><code></body></code></body>")).toBe(
      `<body><code></body></code>${DEV_SCRIPT_TAG}</body>`,
    );
  });

  test("falls back to </html>, then to the end of a fragment", () => {
    expect(injectDevScript("<html><p>x</p></html>")).toBe(`<html><p>x</p>${DEV_SCRIPT_TAG}</html>`);
    expect(injectDevScript("<p>x</p>")).toBe(`<p>x</p>${DEV_SCRIPT_TAG}`);
  });

  test("loads an external module script, never inline code", () => {
    expect(DEV_SCRIPT_TAG).toBe(`<script type="module" src="${DEV_SCRIPT_PATH}"></script>`);
    expect(DEV_SCRIPT).toContain(JSON.stringify(DEV_EVENTS_PATH));
    expect(DEV_SCRIPT_PATH.startsWith("/__whippet/dev/")).toBe(true);
  });
});

describe("isHtmlResponse", () => {
  const response = (type: string | null, status = 200, body: string | null = "x"): Response =>
    new Response(body, { status, headers: type === null ? {} : { "content-type": type } });

  test("is true for HTML bodies only", () => {
    expect(isHtmlResponse(response("text/html; charset=utf-8"), "GET")).toBe(true);
    expect(isHtmlResponse(response("TEXT/HTML"), "POST")).toBe(true);
    expect(isHtmlResponse(response("application/json"), "GET")).toBe(false);
    expect(isHtmlResponse(response("text/htmlx"), "GET")).toBe(false);
    expect(isHtmlResponse(response(null), "GET")).toBe(false);
  });

  test("is false for HEAD, empty and not-modified responses", () => {
    expect(isHtmlResponse(response("text/html"), "HEAD")).toBe(false);
    expect(isHtmlResponse(response("text/html", 204, null), "GET")).toBe(false);
    expect(isHtmlResponse(response("text/html", 304, null), "GET")).toBe(false);
    expect(isHtmlResponse(response("text/html", 200, null), "GET")).toBe(false);
  });
});

describe("overlayPage", () => {
  test("escapes titles and code frames and loads the reload script", () => {
    const html = overlayPage([{ title: "app/<x>.whip", text: 'p(class="a") <script>alert(1)</script>' }]);
    expect(html).toContain("<h2>app/&lt;x&gt;.whip</h2>");
    expect(html).toContain("p(class=&quot;a&quot;) &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert");
    expect(html).toContain(DEV_SCRIPT_TAG);
    expect(html).toContain("(1 problem)");
  });

  test("counts problems", () => {
    expect(
      overlayPage([
        { title: "a", text: "" },
        { title: "b", text: "" },
      ]),
    ).toContain("(2 problems)");
  });
});

describe("isWatched", () => {
  test("accepts sources and anything in public/", () => {
    for (const path of ["app/pages/index.whip", "app\\server.ts", "content/a.md", "whippet.config.ts", "x.css"]) {
      expect(isWatched(path)).toBe(true);
    }
    expect(isWatched("public/logo.png")).toBe(true);
    expect(isWatched("public\\fonts\\a.woff2")).toBe(true);
  });

  test("ignores other files and ignored folders", () => {
    for (const path of ["notes.txt", "node_modules/a/b.ts", "dist/server.js", ".git/HEAD.ts", "a/.cache/b.whip"]) {
      expect(isWatched(path)).toBe(false);
    }
  });
});

describe("watchProject", () => {
  let root = "";
  afterEach(() => {
    removeProject(root);
  });

  test("reports a burst of changes once, and only watched files", async () => {
    root = tempProject({ "app/pages/index.whip": "p A", "notes.txt": "" });
    const calls: string[][] = [];
    const stop = watchProject(root, (paths) => calls.push(paths), 150);
    try {
      await Bun.sleep(50);
      writeFileSync(join(root, "notes.txt"), "ignored");
      writeFileSync(join(root, "app", "pages", "index.whip"), "p B");
      writeFileSync(join(root, "app", "pages", "index.whip"), "p C");
      await until(() => calls.length > 0);
      await Bun.sleep(300);
      expect(calls).toHaveLength(1);
      expect(calls[0]!.map((p) => p.replaceAll("\\", "/"))).toEqual(["app/pages/index.whip"]);
    } finally {
      stop();
    }
  });
});
