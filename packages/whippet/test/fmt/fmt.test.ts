/**
 * `whippet fmt`: formatting one source, and the command over files and directories.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FormatError, FormatterMissingError, format, runFmt, type FmtIo } from "../../src/fmt";

// Prettier and the plugin are installed for the plugin's own package; load them from there.
const FORMATTER = join(import.meta.dir, "..", "..", "..", "prettier-plugin-whippet");
const UGLY = 'p(  class="note" ) Hi { name }\n';
const PRETTY = 'p(class="note") Hi {name}\n';

describe("format", () => {
  test("prints canonical Whippet", async () => {
    expect(await format(UGLY, "Note.whip", { formatterFrom: FORMATTER })).toBe(PRETTY);
  });

  test("refuses a file with errors, with code frames", async () => {
    const promise = format("p(title=x)\n", "Bad.whip");
    await expect(promise).rejects.toBeInstanceOf(FormatError);
    await expect(promise).rejects.toThrow(/error WHIP2004[\s\S]*--> Bad\.whip:1:3/);
  });

  test("refuses a lone carriage return, which Prettier would turn into a line break", async () => {
    await expect(format("p a\rb\n", "Cr.whip")).rejects.toThrow(/Cr\.whip:1: a carriage return/);
  });

  test("explains how to install a missing formatter", () => {
    expect(new FormatterMissingError("prettier").message).toContain("bun add -d prettier prettier-plugin-whippet");
  });
});

describe("runFmt", () => {
  let dir = "";
  let out: string[] = [];
  let err: string[] = [];
  const io = (): FmtIo => ({
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    cwd: dir,
    formatterFrom: FORMATTER,
  });

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "whippet-fmt-"));
    out = [];
    err = [];
    await mkdir(join(dir, "views"));
    await mkdir(join(dir, "node_modules"));
    await writeFile(join(dir, "views", "Note.whip"), UGLY);
    await writeFile(join(dir, "views", "Done.whip"), PRETTY);
    await writeFile(join(dir, "node_modules", "Skip.whip"), UGLY);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("--check reports unformatted files and changes nothing", async () => {
    expect(await runFmt(["--check"], io())).toBe(1);
    expect(out).toEqual([
      "Not formatted: views/Note.whip",
      "whippet fmt: 1 of 2 files are not formatted. Run `whippet fmt` to fix them.",
    ]);
    expect(await readFile(join(dir, "views", "Note.whip"), "utf8")).toBe(UGLY);
  });

  test("formats files in place, skipping node_modules", async () => {
    expect(await runFmt(["views"], io())).toBe(0);
    expect(out).toEqual(["Formatted views/Note.whip", "whippet fmt: formatted 1 of 2 files."]);
    expect(await readFile(join(dir, "views", "Note.whip"), "utf8")).toBe(PRETTY);
    expect(await readFile(join(dir, "node_modules", "Skip.whip"), "utf8")).toBe(UGLY);
    out = [];
    expect(await runFmt(["--check", "views/Note.whip"], io())).toBe(0);
    expect(out).toEqual(["whippet fmt: all 1 checked files are formatted."]);
  });

  test("files with errors are reported and left alone", async () => {
    await writeFile(join(dir, "views", "Bad.whip"), "p(title=x)\n");
    expect(await runFmt([], io())).toBe(1);
    expect(err.join("\n")).toContain("WHIP2004");
    expect(out.at(-1)).toBe("whippet fmt: formatted 1 of 3 files. 1 could not be formatted.");
    expect(await readFile(join(dir, "views", "Bad.whip"), "utf8")).toBe("p(title=x)\n");
  });

  test("missing paths and unknown options", async () => {
    expect(await runFmt(["nope"], io())).toBe(1);
    expect(err).toEqual(["whippet fmt: nope: no such file or directory."]);
    expect(await runFmt(["--fix"], io())).toBe(2);
    expect(await runFmt(["--help"], io())).toBe(0);
    expect(out.at(-1)).toBe("Usage: whippet fmt [--check] [paths...]");
  });
});
