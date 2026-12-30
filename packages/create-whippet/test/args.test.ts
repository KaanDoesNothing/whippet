import { describe, expect, test } from "bun:test";
import { parseArgs } from "../src/args";
import { resolveChoices } from "../src/prompts";

describe("parseArgs", () => {
  test("a folder and every flag", () => {
    expect(
      parseArgs(["my-app", "--template", "app", "--tailwind", "--no-install", "--git", "--local", "../whippet", "-y"]),
    ).toEqual({
      dir: "my-app",
      template: "app",
      tailwind: true,
      install: false,
      git: true,
      local: "../whippet",
      yes: true,
      help: false,
    });
  });

  test("short and inline forms; the last of --x and --no-x wins", () => {
    expect(parseArgs(["-t", "content", "--git", "--no-git", "--local=/w"])).toEqual({
      template: "content",
      git: false,
      local: "/w",
      yes: false,
      help: false,
    });
    expect(parseArgs(["--template=minimal", "-h"])).toEqual({ template: "minimal", yes: false, help: true });
  });

  test.each([
    [["--template", "blog"], 'Unknown template "blog". Choose minimal, content or app.'],
    [["--template"], "--template needs a name: minimal, content or app."],
    [["--local"], "--local needs the path of whippet-lang (packages/whippet)."],
    [["--local="], "--local needs the path of whippet-lang (packages/whippet)."],
    [["--tailwind=yes"], "Unknown option --tailwind=yes."],
    [["--force"], "Unknown option --force."],
    [["a", "b"], 'Give one folder, not "a" and "b".'],
  ])("%p is refused", (argv, message) => {
    expect(parseArgs(argv)).toBe(message);
  });
});

describe("resolveChoices", () => {
  test("without a terminal, defaults fill the gaps but the folder is required", async () => {
    expect(await resolveChoices({ dir: "x", yes: false, help: false }, null)).toEqual({
      dir: "x",
      template: "minimal",
      tailwind: false,
      install: true,
      git: false,
    });
    expect(await resolveChoices({ yes: false, help: false }, null)).toStartWith("Name the folder");
  });

  test("in a terminal it asks only for what the flags left open, and repeats unclear answers", async () => {
    const answers = ["", "blog", "4", "2", "maybe", "y", "N"];
    const questions: string[] = [];
    const choices = await resolveChoices({ install: false, yes: false, help: false }, (question) => {
      questions.push(question);
      return Promise.resolve(answers.shift() ?? "");
    });
    expect(choices).toEqual({ dir: "my-app", template: "content", tailwind: true, install: false, git: false });
    expect(answers).toEqual([]);
    expect(questions.filter((question) => question.includes("Template"))).toHaveLength(3);
    expect(questions.some((question) => question.includes("bun install"))).toBe(false);
  });

  test("templates can be picked by name, and every flag skips its question", async () => {
    const asked: string[] = [];
    const ask = (question: string) => {
      asked.push(question);
      return Promise.resolve("APP");
    };
    expect(
      await resolveChoices({ dir: "d", tailwind: false, install: true, git: true, yes: false, help: false }, ask),
    ).toMatchObject({ template: "app" });
    expect(asked).toHaveLength(1);
  });
});
