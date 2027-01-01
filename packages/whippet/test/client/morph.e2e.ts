/**
 * The runtime's DOM morph (decision 0361) in Chromium: Bun has no DOM, and a test-only DOM library would be a new
 * dependency that behaves like no real browser around focus, dialogs and `moveBefore`. The morph is bundled on the
 * fly into a blank page (./morph-entry.ts); each test builds markup, morphs it and reports what it sees.
 *
 * Run with `bun run e2e`. Not a `*.test.ts` file, so the unit run stays browser-free (decision 0045).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { type Browser, type Page } from "playwright";
import { launchBrowser } from "../e2e-browser.ts";

setDefaultTimeout(20_000);

let browser: Browser;
let page: Page;
let bundle: string;

beforeAll(async () => {
  const result = await Bun.build({
    entrypoints: [join(import.meta.dir, "morph-entry.ts")],
    target: "browser",
    format: "iife",
  });
  const output = result.outputs[0];
  if (!result.success || output === undefined) throw new Error("could not bundle the morph");
  bundle = await output.text();
  browser = await launchBrowser();
});

afterAll(async () => {
  await browser.close();
});

beforeEach(async () => {
  page = await browser.newPage();
  await page.setContent('<!doctype html><html lang="en"><body><main id="root"></main></body></html>');
  await page.addScriptTag({ content: bundle });
});

describe("ranges (decision 0593)", () => {
  test("a block among other items of a list changes only between its comments, keeping its items", async () => {
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      root.innerHTML =
        '<ul><li>First</li><!--w:1--><li data-w-key="a">A</li><li data-w-key="b">B</li><!--/w:1--><li>Last</li></ul>';
      const list = root.querySelector("ul")!;
      const [first, a, b, last] = [...list.children];
      window.whippetMorph!.rangeTo(
        list,
        1,
        '<li data-w-key="b">B!</li><li data-w-key="c">C</li><li data-w-key="a">A</li>',
      );
      const after = [...list.children];
      return {
        html: list.innerHTML,
        kept: after[0] === first && after[1] === b && after[3] === a && after[4] === last,
      };
    });
    expect(result).toEqual({
      html: '<li>First</li><!--w:1--><li data-w-key="b">B!</li><li data-w-key="c">C</li><li data-w-key="a">A</li><!--/w:1--><li>Last</li>',
      kept: true,
    });
  });

  test("rows of a table body: emptied, filled again, and the rows around stay", async () => {
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      root.innerHTML =
        "<table><tbody><tr><th>Head</th></tr><!--w:2--><tr><td>1</td></tr><!--/w:2--><tr><td>Total</td></tr></tbody></table>";
      const body = root.querySelector("tbody")!;
      const [head, , total] = [...body.children];
      window.whippetMorph!.rangeTo(body, 2, "");
      const empty = body.innerHTML;
      window.whippetMorph!.rangeTo(body, 2, "<tr><td>1</td></tr><tr><td>2</td></tr>");
      return { empty, html: body.innerHTML, kept: body.firstElementChild === head && body.lastElementChild === total };
    });
    expect(result).toEqual({
      empty: "<tr><th>Head</th></tr><!--w:2--><!--/w:2--><tr><td>Total</td></tr>",
      html: "<tr><th>Head</th></tr><!--w:2--><tr><td>1</td></tr><tr><td>2</td></tr><!--/w:2--><tr><td>Total</td></tr>",
      kept: true,
    });
  });
});

describe("matching", () => {
  test("patches attributes and text in place, keeping every element", async () => {
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      root.innerHTML = '<p class="a" title="x">one</p><!-- note --><span>two</span>';
      const [p, span] = [...root.children];
      window.whippetMorph!.morphTo(root, '<p class="b" lang="en">uno</p><!-- changed --><span>two</span>');
      return {
        html: root.innerHTML,
        same: root.children[0] === p && root.children[1] === span,
      };
    });
    expect(result).toEqual({ html: '<p class="b" lang="en">uno</p><!-- changed --><span>two</span>', same: true });
  });

  test("patches the root's own attributes", async () => {
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      root.setAttribute("data-whippet", "old");
      root.setAttribute("data-gone", "");
      root.innerHTML = "<p>x</p>";
      const next = document.createElement("main");
      next.id = "root";
      next.setAttribute("data-whippet", "new");
      next.innerHTML = "<p>y</p>";
      window.whippetMorph!.morph(root, next);
      return root.outerHTML;
    });
    expect(result).toBe('<main id="root" data-whippet="new"><p>y</p></main>');
  });

  test("keyed elements move instead of being rewritten, and report the move", async () => {
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      root.innerHTML = '<ul><li data-w-key="a">A</li><li data-w-key="b">B</li><li data-w-key="c">C</li></ul>';
      const items = new Map([...root.querySelectorAll("li")].map((li) => [li.textContent, li]));
      const moved: string[] = [];
      window.whippetMorph!.morphTo(
        root,
        '<ul><li data-w-key="c">C</li><li data-w-key="a">A</li><li data-w-key="b">B!</li></ul>',
        { moved: (element) => moved.push(element.getAttribute("data-w-key") ?? "") },
      );
      const now = [...root.querySelectorAll("li")];
      return {
        text: now.map((li) => li.textContent).join(),
        same: now[0] === items.get("C") && now[1] === items.get("A") && now[2] === items.get("B"),
        moved,
      };
    });
    expect(result).toEqual({ text: "C,A,B!", same: true, moved: ["c"] });
  });

  test("elements with an id are keyed by it", async () => {
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      root.innerHTML = '<section id="one">1</section><section id="two">2</section>';
      const two = document.getElementById("two");
      window.whippetMorph!.morphTo(root, '<section id="two">2</section><section id="three">3</section>');
      return { same: document.getElementById("two") === two, html: root.innerHTML };
    });
    expect(result).toEqual({ same: true, html: '<section id="two">2</section><section id="three">3</section>' });
  });

  test("a keyed element whose tag changed is replaced, never patched into another tag", async () => {
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      root.innerHTML = '<div data-w-key="x">old</div>';
      const old = root.firstElementChild;
      window.whippetMorph!.morphTo(root, '<p data-w-key="x">new</p>');
      return { html: root.innerHTML, replaced: root.firstElementChild !== old };
    });
    expect(result).toEqual({ html: '<p data-w-key="x">new</p>', replaced: true });
  });

  test("removing an unkeyed element from the middle keeps the ones after it", async () => {
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      root.innerHTML = "<h2>Title</h2><p>Error</p><label>Name</label><input>";
      const [, , label, input] = [...root.children];
      window.whippetMorph!.morphTo(root, "<h2>Title</h2><label>Name</label><input>");
      return { html: root.innerHTML, same: root.children[1] === label && root.children[2] === input };
    });
    expect(result).toEqual({ html: "<h2>Title</h2><label>Name</label><input>", same: true });
  });

  test("an inserted unkeyed element does not rebuild the ones after it", async () => {
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      root.innerHTML = "<h2>Title</h2><input>";
      const input = root.children[1];
      const added: string[] = [];
      window.whippetMorph!.morphTo(root, '<h2>Title</h2><p role="alert">Wrong</p><input>', {
        added: (node) => added.push(node.nodeName),
      });
      return { html: root.innerHTML, same: root.children[2] === input, added };
    });
    expect(result).toEqual({ html: '<h2>Title</h2><p role="alert">Wrong</p><input>', same: true, added: ["P"] });
  });

  test("nested lists and mixed text are patched to exactly the new HTML", async () => {
    const before =
      '<div>a<b>b</b>c<ul><li data-w-key="1">1</li><li data-w-key="2">2</li></ul></div><p>end</p><table><tbody><tr><td>x</td></tr></tbody></table>';
    const after =
      '<div>A<i>i</i>c<ul><li data-w-key="2">2</li><li data-w-key="3">3</li><li data-w-key="1">1</li></ul>tail</div><table><tbody><tr><td>y</td><td>z</td></tr></tbody></table>';
    const html = await page.evaluate(
      ([from, to]) => {
        const root = document.getElementById("root")!;
        root.innerHTML = from!;
        window.whippetMorph!.morphTo(root, to!);
        return root.innerHTML;
      },
      [before, after],
    );
    expect(html).toBe(after);
  });
});

describe("hooks", () => {
  test("removing is told about every removed node, and can keep a keyed one in place while it leaves", async () => {
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      root.innerHTML = '<ul><li data-w-key="a">A</li><li data-w-key="b">B</li><li data-w-key="c">C</li></ul>';
      const removed: string[] = [];
      window.whippetMorph!.morphTo(root, '<ul><li data-w-key="a">A</li><li data-w-key="c">C</li></ul>', {
        removing: (node) => {
          removed.push(node.textContent ?? "");
          return false;
        },
      });
      const kept = [...root.querySelectorAll("li")].map((li) => li.textContent).join();
      return { removed, kept };
    });
    // B stays between A and C, where it was, for its leave animation.
    expect(result).toEqual({ removed: ["B"], kept: "A,B,C" });
  });

  test("updating can change what an element becomes: an open dialog stays open", async () => {
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      root.innerHTML = '<dialog id="d"><button>Close</button></dialog>';
      const dialog = root.querySelector("dialog")!;
      dialog.showModal();
      window.whippetMorph!.morphTo(root, '<dialog id="d"><button>Close now</button></dialog>', {
        updating: (from, to) => {
          if (from instanceof HTMLDialogElement && from.open) to.setAttribute("open", "");
        },
      });
      return { open: dialog.open, modal: dialog.matches(":modal"), same: root.firstElementChild === dialog };
    });
    expect(result).toEqual({ open: true, modal: true, same: true });
  });
});

describe("what the visitor is doing", () => {
  test("a focused field keeps focus, selection and the value typed into it", async () => {
    await page.evaluate(() => {
      document.getElementById("root")!.innerHTML = '<label>Name <input name="name" value="Ada"></label><p>0</p>';
    });
    await page.locator("input").fill("Ada Lovelace");
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      const input = root.querySelector("input")!;
      input.setSelectionRange(0, 3);
      window.whippetMorph!.morphTo(root, '<label>Name <input name="name" value="Ada"></label><p>1</p>');
      return {
        focused: document.activeElement === input && input.isConnected,
        value: input.value,
        selection: [input.selectionStart, input.selectionEnd],
        text: root.querySelector("p")!.textContent,
      };
    });
    expect(result).toEqual({ focused: true, value: "Ada Lovelace", selection: [0, 3], text: "1" });
  });

  test("a focused field in a keyed row that moves keeps focus", async () => {
    await page.evaluate(() => {
      document.getElementById("root")!.innerHTML =
        '<div data-w-key="1"><input aria-label="one"></div><div data-w-key="2"><input aria-label="two"></div>';
    });
    await page.getByLabel("two").fill("typed");
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      const input = document.activeElement;
      window.whippetMorph!.morphTo(
        root,
        '<div data-w-key="2"><input aria-label="two"></div><div data-w-key="1"><input aria-label="one"></div>',
      );
      return {
        focused: document.activeElement === input,
        first: root.querySelector("input")!.getAttribute("aria-label"),
      };
    });
    expect(result).toEqual({ focused: true, first: "two" });
  });

  test("…and its selection in a browser without moveBefore (decision 0845)", async () => {
    await page.evaluate(() => {
      // Safari's DOM: rows move with insertBefore, which drops focus.
      Reflect.deleteProperty(Element.prototype, "moveBefore");
      document.getElementById("root")!.innerHTML =
        '<div data-w-key="1"><input aria-label="one"></div><div data-w-key="2"><input aria-label="two"></div>';
    });
    await page.getByLabel("two").fill("typed");
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      const input = document.activeElement as HTMLInputElement; // The field just filled has focus.
      input.setSelectionRange(1, 3, "backward");
      window.whippetMorph!.morphTo(
        root,
        '<div data-w-key="2"><input aria-label="two"></div><div data-w-key="1"><input aria-label="one"></div>',
      );
      return {
        moveBefore: "moveBefore" in root,
        focused: document.activeElement === input,
        selection: [input.selectionStart, input.selectionEnd, input.selectionDirection],
        first: root.querySelector("input")!.getAttribute("aria-label"),
      };
    });
    expect(result).toEqual({ moveBefore: false, focused: true, selection: [1, 3, "backward"], first: "two" });
  });

  test("a scrolled element that stays keeps its scroll position", async () => {
    const result = await page.evaluate(() => {
      const root = document.getElementById("root")!;
      root.innerHTML = `<div id="list" style="height:50px;overflow:auto"><div style="height:500px">tall</div></div>`;
      const list = document.getElementById("list")!;
      list.scrollTop = 120;
      window.whippetMorph!.morphTo(
        root,
        `<div id="list" style="height:50px;overflow:auto"><div style="height:500px">taller</div></div>`,
      );
      return list.scrollTop;
    });
    expect(result).toBe(120);
  });
});
