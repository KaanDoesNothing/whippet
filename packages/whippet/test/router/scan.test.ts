import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { notFoundPage, scanPages, type PageTable } from "../../src/router/scan";

const FIXTURE = join(import.meta.dir, "fixtures/app/pages");

/** A pages directory with empty files at `paths`. */
function pages(paths: readonly string[], name = "pages"): string {
  const dir = join(mkdtempSync(join(tmpdir(), "whippet-scan-")), name);
  mkdirSync(dir, { recursive: true });
  for (const path of paths) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), "p\n");
  }
  return dir;
}

const rel = (table: PageTable, file: string): string => relative(table.dir, file).replaceAll("\\", "/");

describe("scanPages", () => {
  const table = scanPages(FIXTURE);

  test("maps files to paths in matching order: static, then parameters, then catch-alls", () => {
    expect(table.pages.map((page) => [page.path, rel(table, page.file)])).toEqual([
      ["/", "index.whip"],
      ["/about", "about.whip"],
      ["/admin", "admin/index.whip"],
      ["/boom", "boom.whip"],
      ["/files/*", "files/[...path].whip"],
      ["/gone", "gone.whip"],
      ["/props", "props.whip"],
      ["/users", "users/index.whip"],
      ["/users/new", "users/new.whip"],
      ["/users/:id", "users/[id].whip"],
    ]);
  });

  test("collects the layouts around each page, outermost first", () => {
    const layouts = (path: string) =>
      table.pages.find((page) => page.path === path)?.layouts.map((file) => rel(table, file));
    expect(layouts("/")).toEqual(["_layout.whip"]);
    expect(layouts("/users/:id")).toEqual(["_layout.whip", "users/_layout.whip"]);
    expect(layouts("/files/*")).toEqual(["_layout.whip"]);
  });

  test("names the catch-all parameter", () => {
    expect(table.pages.find((page) => page.path === "/files/*")?.rest).toBe("path");
    expect(table.pages.find((page) => page.path === "/users/:id")?.rest).toBeNull();
  });

  test("finds the nearest 404.whip by the path's leading directories", () => {
    const nearest = (path: string) => {
      const found = notFoundPage(table, path);
      return found === null ? null : rel(table, found.file);
    };
    expect(nearest("/nothing")).toBe("404.whip");
    expect(nearest("/")).toBe("404.whip");
    expect(nearest("/users/42/edit")).toBe("users/404.whip");
    expect(nearest("/admin/x")).toBe("admin/404.whip");
    expect(nearest("/files/a")).toBe("404.whip");
    expect(table.notFound.get("users")?.layouts.map((file) => rel(table, file))).toEqual([
      "_layout.whip",
      "users/_layout.whip",
    ]);
    expect(notFoundPage(scanPages(pages(["index.whip"])), "/x")).toBeNull();
  });

  test("orders static segments before parameters at every depth", () => {
    const dir = pages([
      "[org]/[repo].whip",
      "[org]/settings.whip",
      "about/team.whip",
      "[...rest].whip",
      "about.whip",
      "a/[...x].whip",
      "a/b/c.whip",
    ]);
    expect(scanPages(dir).pages.map((page) => page.path)).toEqual([
      "/a/b/c",
      "/a/*",
      "/about",
      "/about/team",
      "/:org/settings",
      "/:org/:repo",
      "/*",
    ]);
  });

  test("refuses two files for one route", () => {
    expect(() => scanPages(pages(["about.whip", "about/index.whip"]))).toThrow(
      "about.whip: it is the same route as about/index.whip (/about).",
    );
    expect(() => scanPages(pages(["users/[id].whip", "users/[slug].whip"]))).toThrow(
      "users/[slug].whip: it is the same route as users/[id].whip (/users/:slug).",
    );
  });

  test("refuses names that are not plain URL segments or parameters", () => {
    expect(() => scanPages(pages(["hello world.whip"]))).toThrow('"hello world" can only contain letters');
    expect(() => scanPages(pages(["[].whip"]))).toThrow('"[]" needs a parameter name such as [id].');
    expect(() => scanPages(pages(["[1x].whip"]))).toThrow("needs a parameter name");
    expect(() => scanPages(pages(["[...all]/x.whip"]))).toThrow("a [...name] catch-all must be a file");
  });

  test("the directory must be named pages, because only pages may use @route", () => {
    expect(() => scanPages(pages(["index.whip"], "routes"))).toThrow(
      'the pages directory must be named "pages", because only files under pages/ may use @route.',
    );
  });
});
