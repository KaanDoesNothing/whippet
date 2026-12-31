/**
 * The components ported in decisions 0674 to 0678, rendered on the server: roles, states and the markup the browser
 * tests in `examples/shadcn` drive. Their keyboard and pointer behaviour is tested there, in Chromium.
 */
import { describe, expect, test } from "bun:test";
import { renderComponent } from "../../src/test/index";
import { monthDays } from "../../src/ui/shadcn/calendar";
import { chartLayout } from "../../src/ui/shadcn/chart";
import { checkedValues } from "../../src/ui/shadcn/menu-types";
import AspectRatio from "../../src/ui/shadcn/AspectRatio.whip";
import Calendar from "../../src/ui/shadcn/Calendar.whip";
import Chart from "../../src/ui/shadcn/Chart.whip";
import Checkbox from "../../src/ui/shadcn/Checkbox.whip";
import Collapsible from "../../src/ui/shadcn/Collapsible.whip";
import Command from "../../src/ui/shadcn/Command.whip";
import DropdownMenu from "../../src/ui/shadcn/DropdownMenu.whip";
import FieldError from "../../src/ui/shadcn/FieldError.whip";
import InputOTP from "../../src/ui/shadcn/InputOTP.whip";
import Menubar from "../../src/ui/shadcn/Menubar.whip";
import ResizableHandle from "../../src/ui/shadcn/ResizableHandle.whip";
import ScrollArea from "../../src/ui/shadcn/ScrollArea.whip";
import Slider from "../../src/ui/shadcn/Slider.whip";
import Toggle from "../../src/ui/shadcn/Toggle.whip";
import ToggleGroup from "../../src/ui/shadcn/ToggleGroup.whip";

describe("helpers", () => {
  test("a month's grid starts on the chosen weekday and has six weeks", () => {
    const days = monthDays("2026-12", 1);
    expect(days).toHaveLength(42);
    expect(days[0]).toBe("2026-11-30");
    expect(days.indexOf("2026-12-01")).toBe(1);
    expect(monthDays("2026-12", 0)[0]).toBe("2026-11-29");
  });

  test("a chart's bars sit in bands under round ticks; lines join the bands' middles", () => {
    const data = [
      { month: "Jan", a: 10, b: 30 },
      { month: "Feb", a: 40, b: 20 },
    ];
    const bars = chartLayout(
      data,
      "month",
      [
        { key: "a", label: "A" },
        { key: "b", label: "B" },
      ],
      "bar",
    );
    expect(bars.ticks.map((tick) => tick.label)).toEqual(["0", "12.5", "25", "37.5", "50"]);
    expect(bars.bars).toHaveLength(4);
    expect(bars.categories.map((category) => category.label)).toEqual(["Jan", "Feb"]);
    const lines = chartLayout(data, "month", [{ key: "a", label: "A" }], "area");
    expect(lines.lines[0]?.line).toStartWith("M");
    expect(lines.lines[0]?.area).toEndWith("Z");
  });

  test("checked menu values include submenus and radio groups", () => {
    expect(
      checkedValues([
        { type: "checkbox", label: "A", value: "a", checked: true },
        { type: "radio", label: "B", value: "b", group: "g", checked: true },
        { type: "sub", label: "More", items: [{ type: "checkbox", label: "C", value: "c", checked: true }] },
      ]),
    ).toEqual(["a", "g:b", "c"]);
  });
});

describe("static parts", () => {
  test("aspect ratio, scroll area and field errors", async () => {
    const box = await renderComponent(AspectRatio, { ratio: "4/3" });
    expect(box.attr("div", "class")).toContain("aspect-[4/3]");
    const area = await renderComponent(ScrollArea, { label: "Tags" });
    expect(area.attr("div", "role")).toBe("region");
    expect(area.attr("div", "tabindex")).toBe("0");
    expect((await renderComponent(FieldError, { errors: [] })).html).toBe("");
    const one = await renderComponent(FieldError, { errors: ["Required."] });
    expect(one.text("[role=alert]")).toBe("Required.");
    const many = await renderComponent(FieldError, { errors: ["A.", "B.", "A."] });
    expect(many.find("li")).toHaveLength(2);
  });

  test("the chart is a named image with the numbers in a table", async () => {
    const view = await renderComponent(Chart, {
      title: "Visitors",
      index: "month",
      series: [{ key: "desktop", label: "Desktop" }],
      data: [{ month: "Jan", desktop: 186 }],
    });
    expect(view.attr("svg", "role")).toBe("img");
    expect(view.attr("svg", "aria-label")).toBe("Visitors: Desktop by month.");
    expect(view.find("rect")).toHaveLength(1);
    expect(view.text("tbody td")).toBe("186");
    expect(view.html).not.toContain("style=");
  });
});

describe("interactive parts", () => {
  test("toggle and toggle group expose their pressed state; only one item is in the tab order", async () => {
    expect((await renderComponent(Toggle, { pressed: true }, { children: "B" })).attr("button", "aria-pressed")).toBe(
      "true",
    );
    const group = await renderComponent(ToggleGroup, {
      id: "align",
      label: "Alignment",
      items: [
        { value: "left", label: "Left" },
        { value: "right", label: "Right" },
      ],
      value: ["right"],
    });
    expect(group.attr("[role=toolbar]", "aria-label")).toBe("Alignment");
    expect(group.attr("#align-1", "aria-pressed")).toBe("true");
    expect(group.attr("#align-1", "tabindex")).toBe("0");
    expect(group.attr("#align-0", "tabindex")).toBe("-1");
  });

  test("menus render every kind of entry with its role", async () => {
    const menu = await renderComponent(DropdownMenu, {
      id: "m",
      label: "Menu",
      items: [
        { type: "label", label: "Group" },
        { type: "checkbox", label: "Bar", value: "bar", checked: true },
        { type: "radio", label: "Top", value: "top", group: "pos" },
        { type: "separator" },
        { type: "sub", label: "More", items: [{ label: "Deep", value: "deep" }] },
        { label: "Docs", href: "/docs" },
      ],
    });
    expect(menu.attr("#m-button", "aria-haspopup")).toBe("menu");
    expect(menu.attr("[role=menuitemcheckbox]", "aria-checked")).toBe("true");
    expect(menu.attr("[role=menuitemradio]", "aria-checked")).toBe("false");
    expect(menu.find("[role=separator]")).toHaveLength(1);
    expect(menu.attr("[data-sub]", "aria-haspopup")).toBe("menu");
    expect(menu.find("[role=menu]")).toHaveLength(2);
    expect(menu.attr("a[role=menuitem]", "href")).toBe("/docs");
    const bar = await renderComponent(Menubar, {
      id: "bar",
      label: "App",
      menus: [
        { label: "File", items: [{ label: "New", value: "new" }] },
        { label: "Edit", items: [{ label: "Undo", value: "undo" }] },
      ],
    });
    expect(bar.attr("[role=menubar]", "aria-label")).toBe("App");
    expect(bar.attr("#bar-0-button", "role")).toBe("menuitem");
    expect(bar.attr("#bar-0-button", "tabindex")).toBe("0");
    expect(bar.attr("#bar-1-button", "tabindex")).toBe("-1");
  });

  test("command, calendar and the code field are labelled for assistive technology", async () => {
    const command = await renderComponent(Command, {
      id: "c",
      label: "Commands",
      groups: [{ heading: "Pages", items: [{ value: "home", label: "Home" }] }],
    });
    expect(command.attr("#c-input", "role")).toBe("combobox");
    expect(command.attr("#c-list", "role")).toBe("listbox");
    expect(command.attr("[role=option]", "aria-selected")).toBe("true");
    const calendar = await renderComponent(Calendar, { id: "cal", value: "2026-12-31", locale: "en-US" });
    expect(calendar.text("#cal-title")).toBe("December 2026");
    expect(calendar.attr("[data-day='2026-12-31']", "aria-pressed")).toBe("true");
    expect(calendar.attr("[data-day='2026-12-31']", "tabindex")).toBe("0");
    expect(calendar.attr("[data-day='2026-12-31']", "aria-label")).toBe("Thursday, December 31, 2026");
    expect(calendar.find("th")).toHaveLength(7);
    const code = await renderComponent(InputOTP, { id: "otp", label: "Code", groups: [3, 3], value: "12" });
    expect(code.attr("input", "autocomplete")).toBe("one-time-code");
    expect(code.find("[data-slot=input-otp-slot]")).toHaveLength(6);
    expect(code.text("[data-slot=input-otp-slot]")).toBe("1");
  });

  test("range slider, half-checked box and resize handle", async () => {
    const range = await renderComponent(Slider, { range: [10, 90], labels: ["Low", "High"] });
    expect(range.find("input[type=range]")).toHaveLength(2);
    expect(range.attr("[data-slot=slider-range]", "x")).toBe("10%");
    expect(range.attr("[data-slot=slider-range]", "width")).toBe("80%");
    const box = await renderComponent(Checkbox, { indeterminate: true, id: "all" });
    expect(box.attr("#all", "indeterminate")).not.toBeNull();
    const handle = await renderComponent(ResizableHandle, { value: 30 });
    expect(handle.attr("[role=separator]", "aria-valuenow")).toBe("30");
    const details = await renderComponent(Collapsible, { open: true });
    expect(details.attr("details", "open")).not.toBeNull();
  });
});
