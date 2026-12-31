/**
 * `whippet-lang/emoji` (decision 0510): the generated table and its naming rules, the values and how templates
 * write them, the loader's WHIP3030 and Markdown shortcodes with WHIP6009.
 */
import { describe, expect, test } from "bun:test";
import { EMOJI_JSON, EMOJI_MODULE, emojiModule } from "../../data/generate-emoji";
import { compileMarkdown } from "../../src/compiler/markdown/index";
import { ROWS } from "../../src/emoji/data";
import { emoji, emojiHtml, emojiNames, findEmoji } from "../../src/emoji/index";
import { templateEmoji } from "../../src/emoji/loader";
import { camelName, emojiRows, type EmojiSource } from "../../src/emoji/names";
import { text } from "../../src/server/attributes";
import { escape } from "../../src/server/escape";

describe("names", () => {
  test("camelCase from shortcodes and descriptions, accents dropped, digits refused", () => {
    expect(camelName("thumbs up")).toBe("thumbsUp");
    expect(camelName("smiley_cat")).toBe("smileyCat");
    expect(camelName("flag: United States")).toBe("flagUnitedStates");
    expect(camelName("piñata")).toBe("pinata");
    expect(camelName("+1")).toBeNull();
    expect(camelName("100")).toBeNull();
    expect(camelName("")).toBeNull();
  });

  test("shortcodes claim names before descriptions, and each name belongs to one emoji", () => {
    const sources: EmojiSource[] = [
      { emoji: "a", description: "joy", aliases: ["first"] },
      { emoji: "b", description: "other thing", aliases: ["joy", "+1"] },
    ];
    expect(emojiRows(sources)).toEqual([
      ["a", "joy", "first", "first"],
      ["b", "other thing", "joy +1", "joy otherThing"],
    ]);
  });

  test("the committed table is what the generator makes from the pinned data", async () => {
    const sources = (await Bun.file(EMOJI_JSON).json()) as EmojiSource[]; // The committed file has this shape.
    expect(await Bun.file(EMOJI_MODULE).text()).toBe(emojiModule(sources));
  });
});

describe("values", () => {
  test("every generated name is a key of `emoji`", () => {
    const names = ROWS.flatMap((row) => row[3].split(" ").filter((name) => name !== ""));
    expect(Object.keys(emoji).sort()).toEqual([...names].sort());
    expect(names.length).toBeGreaterThan(2700);
  });

  test("an emoji is its character in strings and JSON, with its label and shortcode", () => {
    expect(emoji.joy.toString()).toBe("😂");
    expect(`a ${emoji.joy.char}`).toBe("a 😂");
    expect(JSON.stringify({ e: emoji.thumbsUp })).toBe('{"e":"👍"}');
    expect(emoji.joy.label).toBe("face with tears of joy");
    expect(emoji.faceWithTearsOfJoy).toBe(emoji.joy);
    expect(emoji.thumbsUp.shortcode).toBe("+1");
    expect(Object.isFrozen(emoji.joy)).toBe(true);
  });

  test("template text writes an accessible span; attributes write the character", () => {
    expect(escape(emoji.joy)).toBe('<span role="img" aria-label="face with tears of joy">😂</span>');
    expect(text(["Hi ", ""], [emoji.wave]).html).toBe("Hi 👋");
    expect(escape({ toString: () => "<b>" })).toBe("&lt;b&gt;");
  });

  test("emojiHtml escapes its label", () => {
    expect(emojiHtml("x", 'a "b" & <c>')).toBe(
      '<span role="img" aria-label="a &quot;b&quot; &amp; &lt;c&gt;">x</span>',
    );
  });

  test("findEmoji reads GitHub shortcodes and names", () => {
    expect(findEmoji("+1")?.char).toBe("👍");
    expect(findEmoji("smiley_cat")).toBe(emoji.smileyCat);
    expect(findEmoji("thumbsUp")?.char).toBe("👍");
    expect(findEmoji("nope")).toBeNull();
    expect(emojiNames()).toContain("smiley_cat");
    expect(emojiNames()).toContain("smileyCat");
  });
});

describe("WHIP3030 in templates", () => {
  test("an unknown name is reported at its position with the closest name", () => {
    const source = '@import { emoji } from "whippet-lang/emoji"\n\np {emoji.jyo} and {emoji.joy}\n';
    const [found, ...rest] = templateEmoji(source, "app/pages/x.whip");
    expect(rest).toEqual([]);
    expect(found?.code).toBe("WHIP3030");
    expect(found?.suggestion).toBe("Did you mean emoji.joy?");
    expect(source.slice(found?.span.start.offset, found?.span.end.offset)).toBe("jyo");
    expect(found?.span.start).toMatchObject({ line: 3, column: 10 });
  });

  test("a renamed import, attributes and multi-line code are checked; other objects are not", () => {
    const source =
      '@import { emoji as e } from "whippet-lang/emoji"\n\n@let x = other.emoji.zzz\nbutton(title={e.qqqqqqqqqqqqqqqq})\n  | {e.wave}\n';
    const found = templateEmoji(source, "x.whip");
    expect(found.map((d) => source.slice(d.span.start.offset, d.span.end.offset))).toEqual(["qqqqqqqqqqqqqqqq"]);
    expect(found[0]?.suggestion).toContain("camelCase");
  });

  test("templates that do not import emoji are not checked", () => {
    expect(templateEmoji("p {emoji.nothing}\n", "x.whip")).toEqual([]);
    expect(templateEmoji('@import type { Emoji } from "whippet-lang/emoji"\np {emoji.x}\n', "x.whip")).toEqual([]);
  });
});

describe("Markdown shortcodes", () => {
  const md = (body: string, emojiOn = true) => compileMarkdown(body, { filename: "a.md", id: "a", emoji: emojiOn });

  test("shortcodes become spans; code keeps them as written", () => {
    const { code, diagnostics } = md("Nice :tada: and :thumbsUp: and :+1:, but `:tada:` here.\n\n```\n:tada:\n```\n");
    expect(diagnostics).toEqual([]);
    expect(code).toContain('<span role=\\"img\\" aria-label=\\"party popper\\">🎉</span>');
    expect(code).toContain("👍");
    expect(code).toContain("<code>:tada:</code>");
    expect(code).toContain(":tada:\\n</code></pre>");
  });

  test("off by default, and times or words with colons are not shortcodes", () => {
    expect(md("Nice :tada:\n", false).code).toContain("Nice :tada:");
    const { code, diagnostics } = md("At 10:30:45 the key:value:pair moved.\n");
    expect(diagnostics).toEqual([]);
    expect(code).toContain("10:30:45");
  });

  test("an unknown shortcode stays as written with a warning at its place", () => {
    const source = "# Hi\n\nOne :tadaa: two :tadaa: and :123:\n";
    const { code, diagnostics } = md(source);
    expect(code).toContain(":tadaa:");
    expect(diagnostics.map((d) => [d.code, d.severity, d.suggestion])).toEqual([
      ["WHIP6009", "warning", "Did you mean :tada:?"],
      ["WHIP6009", "warning", "Did you mean :tada:?"],
    ]);
    expect(diagnostics.map((d) => d.span.start.offset)).toEqual([
      source.indexOf(":tadaa:"),
      source.lastIndexOf(":tadaa:"),
    ]);
  });

  test("an unknown shortcode without a close name suggests the form", () => {
    const { diagnostics } = md("See :qqqqqqqqqqqqqqqqqq:\n");
    expect(diagnostics[0]?.suggestion).toContain(":partyPopper:");
  });

  test("headings and alt text read the character", () => {
    const { headings, code } = md("# Done :tada:\n\n![A :cat: photo](/cat.png)\n");
    expect(headings[0]?.text).toBe("Done 🎉");
    expect(code).toContain('alt=\\"A 🐱 photo\\"');
  });
});
