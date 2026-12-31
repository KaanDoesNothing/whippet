/**
 * `whippet-lang/ui` rendered on the server (decisions 0520 to 0529): each component's ARIA structure and first state,
 * no `style` attribute (a strict `style-src` needs none), and no browser root around content the caller passes in,
 * so the caller's own browser code keeps working there. Keyboard behavior is tested in `examples/ui`.
 */
import { describe, expect, test } from "bun:test";
import { renderComponent, type QueryableHtml } from "../../src/test/index";
import Accordion from "../../src/ui/components/Accordion.whip";
import AccordionItem from "../../src/ui/components/AccordionItem.whip";
import Combobox from "../../src/ui/components/Combobox.whip";
import CommandPalette from "../../src/ui/components/CommandPalette.whip";
import DataTable from "../../src/ui/components/DataTable.whip";
import Dialog from "../../src/ui/components/Dialog.whip";
import Drawer from "../../src/ui/components/Drawer.whip";
import DropdownMenu from "../../src/ui/components/DropdownMenu.whip";
import Popover from "../../src/ui/components/Popover.whip";
import Skeleton from "../../src/ui/components/Skeleton.whip";
import TabPanel from "../../src/ui/components/TabPanel.whip";
import Tabs from "../../src/ui/components/Tabs.whip";
import Tooltip from "../../src/ui/components/Tooltip.whip";

const CHILD = '<p id="child" data-w-on="[]">Content</p>';

/** Content passed in must not sit inside a browser root of the kit, or its own handlers would stop working (0521). */
function expectChildOutsideRoots(view: QueryableHtml): void {
  let depth = 0;
  const inside: boolean[] = [];
  new HTMLRewriter()
    .on("[data-w-client]", {
      element(element) {
        depth += 1;
        element.onEndTag(() => {
          depth -= 1;
        });
      },
    })
    .on("#child", {
      element() {
        inside.push(depth > 0);
      },
    })
    .transform(view.html);
  expect(inside).toEqual([false]);
}

const noStyle = (view: QueryableHtml) => {
  expect(view.html).not.toMatch(/\sstyle="/);
};

describe("Tabs", () => {
  const tabs = [
    { id: "general", label: "General" },
    { id: "billing", label: "Billing" },
  ];

  test("renders a labelled tablist with the selected tab first in the tab order", async () => {
    const view = await renderComponent(
      Tabs,
      { id: "s", label: "Settings", tabs, selected: "billing" },
      { children: CHILD },
    );
    expect(view.attr("[role=tablist]", "aria-label")).toBe("Settings");
    expect(view.attr("[role=tablist]", "aria-orientation")).toBe("horizontal");
    expect(view.attr("#s-billing-tab", "aria-selected")).toBe("true");
    expect(view.attr("#s-billing-tab", "tabindex")).toBe("0");
    expect(view.attr("#s-general-tab", "tabindex")).toBe("-1");
    expect(view.attr("#s-general-tab", "aria-controls")).toBe("s-general");
    expectChildOutsideRoots(view);
    noStyle(view);
  });

  test("an unknown selected id falls back to the first tab; vertical sets the orientation", async () => {
    const view = await renderComponent(Tabs, { id: "s", label: "S", tabs, selected: "nope", vertical: true });
    expect(view.attr("#s-general-tab", "aria-selected")).toBe("true");
    expect(view.attr("[role=tablist]", "aria-orientation")).toBe("vertical");
    expect(view.attr(".ui-tabs", "class")).toBe("ui-tabs ui-tabs-vertical");
  });

  test("a panel is labelled by its tab", async () => {
    const view = await renderComponent(TabPanel, { tabs: "s", id: "general" }, { children: CHILD });
    expect(view.attr("[role=tabpanel]", "id")).toBe("s-general");
    expect(view.attr("[role=tabpanel]", "aria-labelledby")).toBe("s-general-tab");
    expect(view.attr("[role=tabpanel]", "tabindex")).toBe("0");
    expect(view.html).not.toContain("data-w-client");
  });
});

describe("Accordion", () => {
  test("an item is a heading with a button controlling its region", async () => {
    const view = await renderComponent(
      AccordionItem,
      { id: "a", title: "Shipping", open: true, level: 2 },
      { children: CHILD },
    );
    expect(view.attr("[role=heading]", "aria-level")).toBe("2");
    expect(view.attr("#a-trigger", "aria-expanded")).toBe("true");
    expect(view.attr("#a-trigger", "aria-controls")).toBe("a-panel");
    expect(view.attr("#a-panel", "role")).toBe("region");
    expect(view.attr("#a-panel", "aria-labelledby")).toBe("a-trigger");
    expect(view.text("#a-trigger")).toBe("Shipping");
    expectChildOutsideRoots(view);
    noStyle(view);
  });

  test("closed by default; single marks the group", async () => {
    const item = await renderComponent(AccordionItem, { id: "a", title: "T" });
    expect(item.attr("#a-trigger", "aria-expanded")).toBe("false");
    const group = await renderComponent(Accordion, { id: "g", single: true }, { children: CHILD });
    expect(group.attr(".ui-accordion", "data-single")).toBe("true");
    expect(group.html).not.toContain("data-w-client");
    const many = await renderComponent(Accordion, { id: "g" });
    expect(many.attr(".ui-accordion", "data-single")).toBeNull();
  });
});

describe("DropdownMenu", () => {
  test("a menu button with a hidden menu of items, links and disabled items", async () => {
    const view = await renderComponent(DropdownMenu, {
      id: "m",
      label: "Actions",
      items: [
        { label: "Edit", value: "edit" },
        { label: "Archive", disabled: true },
        { label: "Help", href: "/help" },
      ],
    });
    expect(view.attr("#m-button", "aria-haspopup")).toBe("menu");
    expect(view.attr("#m-button", "aria-expanded")).toBe("false");
    expect(view.attr("#m-menu", "role")).toBe("menu");
    expect(view.attr("#m-menu", "hidden")).not.toBeNull();
    expect(view.attr("#m-menu", "aria-labelledby")).toBe("m-button");
    const items = view.find("[role=menuitem]");
    expect(items.map((item) => item.text)).toEqual(["Edit", "Archive", "Help"]);
    expect(items.map((item) => item.attributes.tabindex)).toEqual(["-1", "-1", "-1"]);
    expect(items[1]?.attributes.value).toBe("Archive");
    expect(items[1]?.attributes["aria-disabled"]).toBe("true");
    expect(items[2]?.attributes.href).toBe("/help");
    expect(view.find("li").every((item) => item.attributes.role === "none")).toBe(true);
    noStyle(view);
  });
});

describe("Combobox", () => {
  const options = [
    { value: "se", label: "Sweden" },
    { value: "ch", label: "Switzerland" },
  ];

  test("a labelled combobox with a collapsed listbox and the chosen value", async () => {
    const view = await renderComponent(Combobox, { id: "c", label: "Country", name: "country", options, value: "ch" });
    expect(view.attr("label", "for")).toBe("c");
    expect(view.attr("#c", "role")).toBe("combobox");
    expect(view.attr("#c", "aria-expanded")).toBe("false");
    expect(view.attr("#c", "aria-autocomplete")).toBe("list");
    expect(view.attr("#c", "aria-controls")).toBe("c-listbox");
    expect(view.attr("#c", "aria-activedescendant")).toBeNull();
    expect(view.attr("#c", "value")).toBe("Switzerland");
    expect(view.attr("input[type=hidden]", "value")).toBe("ch");
    expect(view.attr("#c-listbox", "hidden")).not.toBeNull();
    expect(view.attr("#c-option-1", "aria-selected")).toBe("true");
    expect(view.find("[role=option]")).toHaveLength(50);
    noStyle(view);
  });

  test("limit sets the number of option slots; without name nothing is submitted", async () => {
    const view = await renderComponent(Combobox, { id: "c", label: "Country", source: "/api/countries", limit: 5 });
    expect(view.find("[role=option]")).toHaveLength(5);
    expect(view.has("input[type=hidden]")).toBe(false);
    expect(view.attr("[role=option]", "hidden")).not.toBeNull();
  });
});

describe("Tooltip and Popover", () => {
  test("the tooltip describes its button or link", async () => {
    const view = await renderComponent(Tooltip, { id: "t", text: "Saves the draft" }, { children: "Save" });
    expect(view.attr("button", "aria-describedby")).toBe("t");
    expect(view.attr("#t", "role")).toBe("tooltip");
    expect(view.text("#t")).toBe("Saves the draft");
    const link = await renderComponent(Tooltip, { id: "t", text: "Help", href: "/help" }, { children: "?" });
    expect(link.attr("a", "href")).toBe("/help");
    expect(link.attr("a", "aria-describedby")).toBe("t");
  });

  test("the popover is a native popover dialog its button controls", async () => {
    const view = await renderComponent(
      Popover,
      { id: "p", label: "Filters", title: "Filter orders" },
      { children: CHILD },
    );
    expect(view.attr("button", "popovertarget")).toBe("p");
    expect(view.attr("#p", "popover")).not.toBeNull();
    expect(view.attr("#p", "role")).toBe("dialog");
    expect(view.attr("#p", "aria-labelledby")).toBe("p-title");
    const untitled = await renderComponent(Popover, { id: "p", label: "Filters" });
    expect(untitled.attr("#p", "aria-labelledby")).toBe("p-button");
    expect(view.html).not.toContain("data-w-client");
  });
});

describe("Dialog and Drawer", () => {
  test("a dialog opened and closed by invoker commands, with no script of its own", async () => {
    const view = await renderComponent(
      Dialog,
      { id: "d", title: "Rename", label: "Rename", description: "Choose a name." },
      { children: CHILD, slots: { footer: "<button>OK</button>" } },
    );
    expect(view.attr("button", "commandfor")).toBe("d");
    expect(view.attr("button", "command")).toBe("show-modal");
    expect(view.attr("dialog", "aria-labelledby")).toBe("d-title");
    expect(view.attr("dialog", "aria-describedby")).toBe("d-description");
    expect(view.attr("dialog", "closedby")).toBe("any");
    expect(view.attr("dialog", "data-w-modal")).toBeNull();
    expect(view.attr("[aria-label=Close]", "command")).toBe("close");
    expect(view.text("footer")).toBe("OK");
    expect(view.html).not.toContain("data-w-client");
    noStyle(view);
  });

  test("open makes the runtime show it; the drawer names its side", async () => {
    const open = await renderComponent(Dialog, { id: "d", title: "T", open: true });
    expect(open.attr("dialog", "data-w-modal")).toBe("true");
    expect(open.has("button[command=show-modal]")).toBe(false);
    expect(open.attr("dialog", "aria-describedby")).toBeNull();
    const drawer = await renderComponent(Drawer, { id: "d", title: "Cart", side: "start" });
    expect(drawer.attr("dialog", "class")).toBe("ui-drawer ui-drawer-start");
  });
});

describe("DataTable", () => {
  const columns = [
    { key: "name", label: "Name", sortable: true },
    { key: "age", label: "Age", numeric: true },
  ];
  const rows = Array.from({ length: 12 }, (_, index) => ({ id: index, name: `P${String(index)}`, age: 20 + index }));

  test("in the browser: one page of row slots, the rest hidden, a sortable header and a status", async () => {
    const view = await renderComponent(DataTable, {
      id: "t",
      caption: "People",
      columns,
      rows,
      pageSize: 5,
      selectable: true,
    });
    expect(view.text("caption")).toBe("People");
    expect(view.attr(".ui-table-scroll", "role")).toBe("region");
    expect(view.attr(".ui-table-scroll", "aria-labelledby")).toBe("t-caption");
    expect(view.find("tbody tr")).toHaveLength(6);
    expect(view.find("tbody tr:not([hidden]) td:nth-child(2)").map((cell) => cell.text)).toEqual([
      "P0",
      "P1",
      "P2",
      "P3",
      "P4",
    ]);
    expect(view.has("th button.ui-table-sort")).toBe(true);
    expect(view.find("th[scope=col]")).toHaveLength(3);
    expect(view.attr("td.ui-numeric", "class")).toBe("ui-numeric");
    expect(view.text(".ui-table-status")).toBe("Page 1 of 3, 12 rows");
    expect(view.attr("tbody input", "aria-label")).toBe("Select P0");
    noStyle(view);
  });

  test("on the server: the given rows, the given sort and the total", async () => {
    const view = await renderComponent(DataTable, {
      id: "t",
      caption: "People",
      columns,
      rows: rows.slice(5, 10),
      server: true,
      total: 12,
      pageSize: 5,
      page: 2,
      sort: "name",
      direction: "descending",
    });
    expect(view.find("tbody tr")).toHaveLength(5);
    expect(view.text("tbody tr td")).toBe("P5");
    expect(view.attr("th:nth-child(1)", "aria-sort")).toBe("descending");
    expect(view.text(".ui-table-status")).toBe("Page 2 of 3, 12 rows");
    const empty = await renderComponent(DataTable, { id: "t", caption: "People", columns, rows: [], server: true });
    expect(empty.text("tbody")).toBe("No rows");
  });
});

describe("CommandPalette and Skeleton", () => {
  test("the palette lists its shortcut, and is a modal combobox over a listbox", async () => {
    const view = await renderComponent(CommandPalette, {
      id: "p",
      items: [
        { id: "home", label: "Home", href: "/" },
        { id: "new", label: "New file", group: "Actions" },
      ],
    });
    expect(view.attr(".ui-palette", "data-shortcut")).toBe("Search");
    expect(view.attr(".ui-palette-button", "aria-haspopup")).toBe("dialog");
    expect(view.attr("dialog", "data-w-modal")).toBe("true");
    // A closed modal dialog is hidden by the browser, not by `hidden` (decision 0671).
    expect(view.attr("dialog", "hidden")).toBeNull();
    expect(view.attr("input", "role")).toBe("combobox");
    expect(view.attr("input", "aria-controls")).toBe("p-list");
    expect(view.find("[role=option]").map((option) => option.text)).toEqual(["Home", "New file Actions"]);
    const bare = await renderComponent(CommandPalette, { id: "p", items: [], button: false });
    expect(bare.has(".ui-palette-button")).toBe(false);
  });

  test("skeleton shapes are hidden behind one status", async () => {
    const view = await renderComponent(Skeleton, { lines: 2, label: "Loading posts" });
    expect(view.text("[role=status]")).toBe("Loading posts");
    expect(view.find(".ui-skeleton")).toHaveLength(2);
    expect(view.find(".ui-skeleton").every((shape) => shape.attributes["aria-hidden"] === "true")).toBe(true);
    const circle = await renderComponent(Skeleton, { shape: "circle", lines: 4 });
    expect(circle.find(".ui-skeleton-circle")).toHaveLength(1);
    expect(circle.text("[role=status]")).toBe("Loading");
  });
});
