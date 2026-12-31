/**
 * The browser helpers' pure parts (decisions 0512 to 0517): words per language, key names, `mod`, the typing rule,
 * `toast` event details, the `clock` store, what the helpers do on the server, and the scripts' server side. Their
 * DOM behaviour runs in Chromium (examples/helpers/test/helpers.e2e.ts).
 */
import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { matchesKeys, waitsWhileTyping, type KeyboardEventLike } from "../../src/client/modifiers";
import { ariaKeys, comboKeys, keyLabels } from "../../src/client/shortcuts/keys";
import { clock, confirm, copy, share, shortcut, storeInfo, toast } from "../../src/client/store";
import { toastDetail } from "../../src/client/toast/entry";
import { bundleHelper, createHelperScripts, sourceUsesShortcuts, UI_FILES } from "../../src/client/ui/asset";
import { helperLabels } from "../../src/client/ui/labels";

const key = (pressed: string, held: Partial<KeyboardEventLike> = {}): KeyboardEventLike => ({
  key: pressed,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...held,
});

describe("words", () => {
  test("by the language part of the tag, English otherwise", () => {
    expect(helperLabels("de-AT").cancel).toBe("Abbrechen");
    expect(helperLabels("FR").linkCopied).toBe("Lien copié");
    expect(helperLabels("xx")).toEqual(helperLabels("en"));
    expect(helperLabels().confirm).toBe("OK");
  });

  test("every language has every word", () => {
    for (const lang of ["en", "de", "fr", "es", "it", "nl", "pt"]) {
      expect(Object.values(helperLabels(lang)).every((word) => word !== "")).toBe(true);
    }
  });
});

describe("keys", () => {
  test("`mod` is Cmd on Apple platforms and Ctrl elsewhere", () => {
    expect(matchesKeys(["mod", "k"], key("k", { ctrlKey: true }), false)).toBe(true);
    expect(matchesKeys(["mod", "k"], key("k", { metaKey: true }), false)).toBe(false);
    expect(matchesKeys(["mod", "k"], key("k", { metaKey: true }), true)).toBe(true);
    expect(matchesKeys(["mod", "k"], key("k"))).toBe(false);
    expect(matchesKeys(["question"], key("?", { shiftKey: true }))).toBe(true);
  });

  test("single keys wait while typing; combinations do not", () => {
    expect(waitsWhileTyping(["slash"])).toBe(true);
    expect(waitsWhileTyping(["shift", "a"])).toBe(true);
    expect(waitsWhileTyping(["mod", "k"])).toBe(false);
    expect(waitsWhileTyping(["alt", "n"])).toBe(false);
  });

  test("labels and aria-keyshortcuts per platform", () => {
    expect(comboKeys("mod.shift.K")).toEqual(["mod", "shift", "k"]);
    expect(keyLabels(["mod", "k"], false)).toEqual(["Ctrl", "K"]);
    expect(keyLabels(["mod", "shift", "arrow-up"], true)).toEqual(["⌘", "⇧", "↑"]);
    expect(keyLabels(["page-down", "question"], false)).toEqual(["PageDown", "?"]);
    expect(ariaKeys(["mod", "k"], false)).toBe("Control+K");
    expect(ariaKeys(["mod", "k"], true)).toBe("Meta+K");
    expect(ariaKeys(["shift", "page-down"], true)).toBe("Shift+PageDown");
  });
});

describe("toast events", () => {
  test("a string or an object with a message, a known tone and a duration", () => {
    expect(toastDetail("Saved")).toEqual({ message: "Saved" });
    expect(toastDetail({ message: "Saved", tone: "success", duration: 0 })).toEqual({
      message: "Saved",
      tone: "success",
      duration: 0,
    });
    expect(toastDetail({ message: "Saved", tone: "loud", duration: -1 })).toEqual({ message: "Saved" });
    expect(toastDetail("")).toBeNull();
    expect(toastDetail({ message: 3 })).toBeNull();
    expect(toastDetail(null)).toBeNull();
  });
});

describe("on the server", () => {
  test("the clock store renders `now: null` and names its kind", () => {
    expect(clock.now).toBeNull();
    expect(storeInfo(clock)).toEqual({ name: "whippet:clock", json: '{"now":null}', persist: null, kind: "clock" });
  });

  test("the helpers do nothing and answer as refused", async () => {
    const close = toast("x");
    close();
    expect(typeof close).toBe("function");
    await expect(confirm("Sure?")).resolves.toBe(false);
    await expect(copy("x")).resolves.toBe(false);
    await expect(share({ url: "https://example.com" })).resolves.toBe("failed");
    const remove = shortcut("mod.k", "Search", () => undefined);
    remove();
    expect(typeof remove).toBe("function");
  });
});

describe("the scripts", () => {
  test("toasts on every page when on, shortcuts where the HTML lists one, served by their hash", async () => {
    const scripts = createHelperScripts({ path: "/_whippet", toasts: true });
    const plain = await scripts.head("<p>Hi</p>");
    expect(plain).toMatch(/^<script type="module" src="\/_whippet\/ui\/[a-f0-9]{16}\.js"><\/script>$/);
    const both = await scripts.head('<button data-shortcut="Search">');
    expect(both.match(/<script /g)).toHaveLength(2);
    const url = /src="([^"]+)"/.exec(plain)?.[1] ?? "";
    const response = await scripts.serve(new Request(`http://x${url}`));
    expect(response?.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(await response?.text()).toContain("data-w-toasts");
    expect(await scripts.serve(new Request("http://x/_whippet/ui/0000000000000000.js"))).toBeNull();
    expect(await scripts.serve(new Request("http://x/other.js"))).toBeNull();
    expect(await scripts.serve(new Request(`http://x${url}`, { method: "POST" }))).toBeNull();
  });

  test("off, a page without shortcuts gets nothing; escaped text never asks for the script", async () => {
    const scripts = createHelperScripts({ path: "/w", toasts: false });
    expect(await scripts.head("<p>data-shortcut=&quot;x&quot;</p>")).toBe("");
  });

  test("in production a built script is read, not bundled; without one, it is bundled (decision 0594)", async () => {
    const root = await mkdtemp(join(tmpdir(), "whippet-ui-"));
    try {
      await mkdir(join(root, "_whippet", "ui"), { recursive: true });
      await writeFile(join(root, UI_FILES.toasts), "/* built toasts */");
      const built = createHelperScripts({ path: "/_whippet", toasts: true, root, production: true });
      const url = /src="([^"]+)"/.exec(await built.head("<p>Hi</p>"))?.[1] ?? "";
      expect(await (await built.serve(new Request(`http://x${url}`)))?.text()).toBe("/* built toasts */");
      const dev = createHelperScripts({ path: "/_whippet", toasts: true, root, production: false });
      const devUrl = /src="([^"]+)"/.exec(await dev.head("<p>Hi</p>"))?.[1] ?? "";
      expect(await (await dev.serve(new Request(`http://x${devUrl}`)))?.text()).toContain("data-w-toasts");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a source lists a shortcut when it has the attribute", () => {
    expect(sourceUsesShortcuts('button(data-shortcut="mod+k") Go')).toBe(true);
    expect(sourceUsesShortcuts("<kbd data-shortcut>?</kbd>")).toBe(true);
    expect(sourceUsesShortcuts("p No shortcuts here")).toBe(false);
  });

  test("the shortcuts script does not carry the toast region", async () => {
    const code = await bundleHelper("shortcuts");
    expect(code).toContain("data-w-shortcuts");
    expect(code).not.toContain("data-w-toasts");
  });
});
