/**
 * The shadcn components written in the nested form (decisions 0690 and 0691), rendered on the server: each part
 * lands in the markup its listed entry has, with its content and the attributes of its call. Keyboard and pointer
 * behaviour is tested in `examples/shadcn`, in Chromium.
 */
import { describe, expect, test } from "bun:test";
import { renderComponent } from "../../src/test/index";
import { menuEntries } from "../../src/ui/shadcn/menu-types";
import { commandGroups, contentText } from "../../src/ui/shadcn/command";
import NestedParts from "./fixtures/NestedParts.whip";

const page = await renderComponent(NestedParts, {});
const texts = (selector: string) => page.find(selector).map((element) => element.text);
const attrs = (selector: string, name: string) => page.find(selector).map((element) => element.attributes[name]);

describe("menus", () => {
  test("a dropdown menu lists its listed items, then its parts in order, groups flattened", () => {
    expect(texts("#dm-menu [role^=menuitem]")).toEqual([
      "Listed",
      "ProfileP",
      "Billing",
      "Status bar",
      "Top",
      "Bottom",
      "Invite",
      "Email",
      "Delete",
    ]);
    expect(page.text("#dm-menu [role=presentation]")).toBe("My account");
    expect(page.find("#dm-menu [role=separator]")).toHaveLength(1);
  });

  test("each kind of part has its role, state and the attributes of its call", () => {
    expect(page.attr("#dm-menu [data-value=profile]", "data-part")).toBe("true");
    expect(page.attr("#dm-menu [data-value=profile]", "data-w-on")).toContain('"event":"select"');
    expect(page.attr("#dm-menu [data-value=listed]", "data-part")).toBeNull();
    expect(page.attr("#dm-menu a[role=menuitem]", "href")).toBe("/billing");
    expect(page.attr("#dm-menu [role=menuitemcheckbox]", "aria-checked")).toBe("true");
    expect(page.attr("#dm-menu [role=menuitemcheckbox]", "data-w-on")).toContain('"bind":"bar"');
    // The field binding `bind:` adds for `checked` and `value` is left out: a menu item is a button.
    expect(page.attr("#dm-menu [role=menuitemcheckbox]", "data-w-bind")).toBeNull();
    expect(attrs("#dm-menu [role=menuitemradio]", "aria-checked")).toEqual(["true", "false"]);
    expect(page.find("#dm-menu [role=menuitemradio]")[1]?.attributes["data-w-on"]).toContain('"bind":"position"');
    expect(page.attr("#dm-menu [data-sub]", "aria-haspopup")).toBe("menu");
    expect(page.attr("#dm-menu [data-slot=dropdown-menu-sub-content]", "aria-labelledby")).toBe(
      page.attr("#dm-menu [data-sub]", "id"),
    );
    expect(page.attr("#dm-menu [data-value=delete]", "aria-disabled")).toBe("true");
    expect(page.attr("#dm-menu [data-value=delete]", "data-variant")).toBe("destructive");
  });

  test("a context menu's area is the content that is not a part", () => {
    expect(page.text("#cm-area")).toBe("Right click here");
    expect(texts("#cm-menu [role=menuitem]")).toEqual(["Back"]);
  });

  test("a menubar renders one menu per MenubarMenu", () => {
    expect(texts("[role=menubar] [data-slot=dropdown-menu-trigger]")).toEqual(["File", "Edit"]);
    expect(texts("#mb-1-menu [role=menuitem]")).toEqual(["Undo"]);
  });
});

describe("toolbars, commands and navigation", () => {
  test("a toggle group's items keep their content, label and pressed state", () => {
    expect(attrs("#tg button", "aria-pressed")).toEqual(["true", "false"]);
    expect(attrs("#tg button", "aria-label")).toEqual(["Bold", undefined]);
    expect(attrs("#tg button", "disabled")).toEqual([undefined, ""]);
    expect(texts("#tg button")).toEqual(["B", "I"]);
  });

  test("a command matches a part's text; items outside a group form one without a heading", () => {
    expect(attrs("#cmd-list [role=option]", "id")).toEqual(["cmd-item-0", "cmd-item-1", "cmd-item-2"]);
    expect(attrs("#cmd-list [role=option]", "data-value")).toEqual(["Calendar", undefined, "profile"]);
    expect(page.attr("#cmd-list a[role=option]", "href")).toBe("/docs");
    expect(page.find("#cmd-list [role=group]")).toHaveLength(2);
    expect(page.find("#cmd-list [data-slot=command-separator]")).toHaveLength(1);
  });

  test("a command dialog lists its parts' text", () => {
    expect(page.html).toContain("Home");
  });

  test("a navigation menu renders a panel item and a link from parts", () => {
    expect(page.text("#nm-0-trigger")).toBe("Getting started");
    expect(page.attr("#nm-0-panel a", "aria-current")).toBe("page");
    expect(page.text("#nm-0-panel a")).toBe("IntroductionRead the docs.");
    expect(attrs("[data-slot=navigation-menu-link]", "href")).toEqual(["/docs", "/blog"]);
  });

  test("a resize handle in a stacked group is a horizontal separator", () => {
    expect(page.attr("[data-slot=resizable-handle]", "aria-orientation")).toBe("horizontal");
    expect(page.attr("[data-slot=resizable-handle]", "aria-label")).toBe("Resize rows");
    expect(texts("[data-slot=resizable-panel]")).toEqual(["Top", "Bottom"]);
  });
});

describe("helpers", () => {
  test("menuEntries keeps listed items first and skips unknown parts", () => {
    const part = { name: "Other", props: {}, attrs: {}, content: null, slots: {}, children: [] };
    expect(menuEntries([part], [{ label: "A" }])).toEqual([{ label: "A" }]);
  });

  test("contentText reads the text of rendered content", async () => {
    expect(await contentText(() => Promise.resolve("<b>Calendar</b> &amp;\n dates"))).toBe("Calendar & dates");
    expect(await contentText(null)).toBe("");
    expect(await commandGroups([], [{ heading: "A", items: [] }])).toEqual([{ heading: "A", items: [] }]);
  });
});
