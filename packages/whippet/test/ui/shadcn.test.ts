/**
 * The shadcn/ui port rendered on the server (decisions 0655 to 0660): shadcn's classes and data-slot attributes, the
 * caller's class merged last, attributes passed through, ARIA wiring between parts, and no `style` attribute.
 * Keyboard and axe run in examples/shadcn.
 */
import { describe, expect, test } from "bun:test";
import { renderComponent, type QueryableHtml } from "../../src/test/index";
import Accordion from "../../src/ui/shadcn/Accordion.whip";
import AccordionItem from "../../src/ui/shadcn/AccordionItem.whip";
import Alert from "../../src/ui/shadcn/Alert.whip";
import AlertDescription from "../../src/ui/shadcn/AlertDescription.whip";
import AlertDialog from "../../src/ui/shadcn/AlertDialog.whip";
import AlertDialogAction from "../../src/ui/shadcn/AlertDialogAction.whip";
import AlertDialogCancel from "../../src/ui/shadcn/AlertDialogCancel.whip";
import AlertDialogTitle from "../../src/ui/shadcn/AlertDialogTitle.whip";
import AlertTitle from "../../src/ui/shadcn/AlertTitle.whip";
import Avatar from "../../src/ui/shadcn/Avatar.whip";
import AvatarFallback from "../../src/ui/shadcn/AvatarFallback.whip";
import AvatarImage from "../../src/ui/shadcn/AvatarImage.whip";
import Badge from "../../src/ui/shadcn/Badge.whip";
import Breadcrumb from "../../src/ui/shadcn/Breadcrumb.whip";
import BreadcrumbEllipsis from "../../src/ui/shadcn/BreadcrumbEllipsis.whip";
import BreadcrumbLink from "../../src/ui/shadcn/BreadcrumbLink.whip";
import BreadcrumbPage from "../../src/ui/shadcn/BreadcrumbPage.whip";
import BreadcrumbSeparator from "../../src/ui/shadcn/BreadcrumbSeparator.whip";
import Button from "../../src/ui/shadcn/Button.whip";
import Card from "../../src/ui/shadcn/Card.whip";
import CardTitle from "../../src/ui/shadcn/CardTitle.whip";
import Checkbox from "../../src/ui/shadcn/Checkbox.whip";
import Combobox from "../../src/ui/shadcn/Combobox.whip";
import CommandDialog from "../../src/ui/shadcn/CommandDialog.whip";
import DataTable from "../../src/ui/shadcn/DataTable.whip";
import Dialog from "../../src/ui/shadcn/Dialog.whip";
import DialogClose from "../../src/ui/shadcn/DialogClose.whip";
import DialogTrigger from "../../src/ui/shadcn/DialogTrigger.whip";
import Drawer from "../../src/ui/shadcn/Drawer.whip";
import DropdownMenu from "../../src/ui/shadcn/DropdownMenu.whip";
import FormField from "../../src/ui/shadcn/FormField.whip";
import Input from "../../src/ui/shadcn/Input.whip";
import Label from "../../src/ui/shadcn/Label.whip";
import LucideIcon from "../../src/ui/shadcn/LucideIcon.whip";
import PaginationEllipsis from "../../src/ui/shadcn/PaginationEllipsis.whip";
import PaginationLink from "../../src/ui/shadcn/PaginationLink.whip";
import PaginationNext from "../../src/ui/shadcn/PaginationNext.whip";
import PaginationPrevious from "../../src/ui/shadcn/PaginationPrevious.whip";
import Popover from "../../src/ui/shadcn/Popover.whip";
import Progress from "../../src/ui/shadcn/Progress.whip";
import RadioGroup from "../../src/ui/shadcn/RadioGroup.whip";
import RadioGroupItem from "../../src/ui/shadcn/RadioGroupItem.whip";
import Select from "../../src/ui/shadcn/Select.whip";
import SelectGroup from "../../src/ui/shadcn/SelectGroup.whip";
import SelectItem from "../../src/ui/shadcn/SelectItem.whip";
import Separator from "../../src/ui/shadcn/Separator.whip";
import Sheet from "../../src/ui/shadcn/Sheet.whip";
import Skeleton from "../../src/ui/shadcn/Skeleton.whip";
import Slider from "../../src/ui/shadcn/Slider.whip";
import Switch from "../../src/ui/shadcn/Switch.whip";
import Table from "../../src/ui/shadcn/Table.whip";
import TableHead from "../../src/ui/shadcn/TableHead.whip";
import Tabs from "../../src/ui/shadcn/Tabs.whip";
import TabsContent from "../../src/ui/shadcn/TabsContent.whip";
import Textarea from "../../src/ui/shadcn/Textarea.whip";
import Toaster from "../../src/ui/shadcn/Toaster.whip";
import Tooltip from "../../src/ui/shadcn/Tooltip.whip";

const noStyle = (view: QueryableHtml): void => {
  expect(view.html).not.toMatch(/\sstyle="/);
};

const classes = (view: QueryableHtml, selector: string): string[] => (view.attr(selector, "class") ?? "").split(" ");

describe("Button and Badge", () => {
  test("default variant and size, with the caller's class last and conflicts resolved", async () => {
    const view = await renderComponent(Button, { class: "px-8 w-full", "aria-label": "Save" }, { children: "Save" });
    expect(view.attr("button", "type")).toBe("button");
    expect(view.attr("button", "data-slot")).toBe("button");
    expect(view.attr("button", "data-variant")).toBe("default");
    expect(view.attr("button", "aria-label")).toBe("Save");
    const list = classes(view, "button");
    expect(list).toContain("bg-primary");
    expect(list).toContain("px-8");
    expect(list).not.toContain("px-4");
    expect(list.at(-1)).toBe("w-full");
    noStyle(view);
  });

  test("variants, sizes, submit, disabled and links", async () => {
    const outline = await renderComponent(Button, { variant: "outline", size: "sm", type: "submit", disabled: true });
    expect(classes(outline, "button")).toContain("border");
    expect(classes(outline, "button")).toContain("h-8");
    expect(outline.attr("button", "type")).toBe("submit");
    expect(outline.attr("button", "disabled")).not.toBeNull();
    const link = await renderComponent(
      Button,
      { href: "/docs", variant: "link", disabled: true },
      { children: "Docs" },
    );
    expect(link.attr("a", "href")).toBe("/docs");
    expect(link.attr("a", "aria-disabled")).toBe("true");
    expect(link.attr("a", "tabindex")).toBe("-1");
    expect(link.find("button")).toHaveLength(0);
  });

  test("as renders another element, in place of asChild (decision 0673)", async () => {
    const label = await renderComponent(
      Button,
      { as: "label", variant: "outline", disabled: true },
      { children: "Upload" },
    );
    expect(label.find("label")).toHaveLength(1);
    expect(label.attr("label", "type")).toBeNull();
    expect(label.attr("label", "aria-disabled")).toBe("true");
    expect(classes(label, "label")).toContain("border");
    const badge = await renderComponent(Badge, { as: "li" }, { children: "New" });
    expect(badge.find("li")).toHaveLength(1);
  });

  test("badges are spans or links", async () => {
    const span = await renderComponent(Badge, { variant: "secondary" }, { children: "New" });
    expect(classes(span, "span")).toContain("bg-secondary");
    const link = await renderComponent(Badge, { href: "/x", variant: "outline" });
    expect(link.attr("a", "data-variant")).toBe("outline");
  });
});

describe("static parts", () => {
  test("cards, headings and data-slot", async () => {
    const card = await renderComponent(Card, { class: "max-w-sm", id: "c" }, { children: "<p>x</p>" });
    expect(card.attr("#c", "data-slot")).toBe("card");
    expect(classes(card, "#c")).toContain("max-w-sm");
    const title = await renderComponent(CardTitle, { level: 2 }, { children: "Revenue" });
    expect(title.attr("div", "role")).toBe("heading");
    expect(title.attr("div", "aria-level")).toBe("2");
    const plain = await renderComponent(CardTitle, {});
    expect(plain.attr("div", "role")).toBeNull();
  });

  test("fields: input type and attributes, textarea text, label for", async () => {
    const input = await renderComponent(Input, { type: "email", name: "email", "aria-invalid": "true", class: "h-10" });
    expect(input.attr("input", "type")).toBe("email");
    expect(input.attr("input", "name")).toBe("email");
    expect(classes(input, "input")).toContain("h-10");
    expect(classes(input, "input")).not.toContain("h-9");
    const area = await renderComponent(Textarea, { value: "Hi <b>", name: "bio" });
    expect(area.text("textarea")).toBe("Hi <b>");
    const label = await renderComponent(Label, { for: "email" }, { children: "Email" });
    expect(label.attr("label", "for")).toBe("email");
  });

  test("separator roles, skeleton hidden, alert role and variants", async () => {
    const decorative = await renderComponent(Separator, {});
    expect(decorative.attr("div", "role")).toBe("none");
    const vertical = await renderComponent(Separator, { orientation: "vertical", decorative: false });
    expect(vertical.attr("div", "role")).toBe("separator");
    expect(vertical.attr("div", "aria-orientation")).toBe("vertical");
    const skeleton = await renderComponent(Skeleton, { class: "h-4 w-32" });
    expect(skeleton.attr("div", "aria-hidden")).toBe("true");
    const alert = await renderComponent(Alert, { variant: "destructive" }, { children: "x" });
    expect(alert.attr("div", "role")).toBe("alert");
    expect(classes(alert, "div")).toContain("text-destructive");
    const title = await renderComponent(AlertTitle, {}, { children: "Heads up" });
    expect(title.attr("div", "data-slot")).toBe("alert-title");
    const description = await renderComponent(AlertDescription, {});
    expect(description.attr("div", "data-slot")).toBe("alert-description");
  });

  test("avatar, breadcrumb and pagination", async () => {
    const avatar = await renderComponent(Avatar, { size: "lg" }, { children: "x" });
    expect(avatar.attr("span", "data-size")).toBe("lg");
    const image = await renderComponent(AvatarImage, { src: "/a.png", alt: "Ada" });
    expect(image.attr("img", "alt")).toBe("Ada");
    const fallback = await renderComponent(AvatarFallback, {}, { children: "AL" });
    expect(fallback.text("span")).toBe("AL");
    const nav = await renderComponent(Breadcrumb, {});
    expect(nav.attr("nav", "aria-label")).toBe("Breadcrumb");
    const page = await renderComponent(BreadcrumbPage, {}, { children: "Here" });
    expect(page.attr("span", "aria-current")).toBe("page");
    const link = await renderComponent(BreadcrumbLink, { href: "/" }, { children: "Home" });
    expect(link.attr("a", "href")).toBe("/");
    const separator = await renderComponent(BreadcrumbSeparator, {});
    expect(separator.attr("li", "aria-hidden")).toBe("true");
    const ellipsis = await renderComponent(BreadcrumbEllipsis, {});
    expect(ellipsis.text(".sr-only")).toBe("More");
    const active = await renderComponent(PaginationLink, { href: "?page=2", isActive: true }, { children: "2" });
    expect(active.attr("a", "aria-current")).toBe("page");
    expect(classes(active, "a")).toContain("border");
    const previous = await renderComponent(PaginationPrevious, { href: "?page=1" });
    expect(previous.attr("a", "aria-label")).toBe("Go to previous page");
    const next = await renderComponent(PaginationNext, { href: "?page=3" });
    expect(next.attr("a", "aria-label")).toBe("Go to next page");
    const gap = await renderComponent(PaginationEllipsis, {});
    expect(gap.attr("span", "aria-hidden")).toBe("true");
  });

  test("tables scroll in a named region only when labelled", async () => {
    const plain = await renderComponent(Table, {});
    expect(plain.attr("[data-slot=table-container]", "role")).toBeNull();
    const named = await renderComponent(Table, { label: "Invoices" });
    expect(named.attr("[data-slot=table-container]", "role")).toBe("region");
    expect(named.attr("[data-slot=table-container]", "tabindex")).toBe("0");
    const head = await renderComponent(TableHead, { scope: "row" }, { children: "Name" });
    expect(head.attr("th", "scope")).toBe("row");
  });

  test("icons are decorative", async () => {
    for (const name of [
      "x",
      "check",
      "chevron-down",
      "chevron-up",
      "chevron-left",
      "chevron-right",
      "ellipsis",
      "circle",
      "search",
      "minus",
    ]) {
      const icon = await renderComponent(LucideIcon, { name });
      expect(icon.attr("svg", "aria-hidden")).toBe("true");
      expect(icon.html).toMatch(/<(path|circle)/);
    }
  });
});

describe("overlays on <dialog>", () => {
  test("a dialog with a title, a description, a close button, and its trigger", async () => {
    const view = await renderComponent(
      Dialog,
      { id: "edit", title: "Edit profile", description: "Save when done." },
      { children: "<p>Body</p>" },
    );
    expect(view.attr("dialog", "aria-labelledby")).toBe("edit-title");
    expect(view.attr("dialog", "aria-describedby")).toBe("edit-description");
    expect(view.text("#edit-title")).toBe("Edit profile");
    expect(view.text("#edit-description")).toBe("Save when done.");
    expect(view.attr("[data-slot=dialog-close]", "command")).toBe("close");
    // The runtime opens and closes it from its `open` state (decision 0671); closed, it has no `open`.
    expect(view.attr("dialog", "data-w-modal")).toBe("true");
    expect(view.attr("dialog", "open")).toBeNull();
    noStyle(view);
    const open = await renderComponent(Dialog, {
      id: "edit",
      open: true,
      showCloseButton: false,
      hasDescription: true,
    });
    expect(open.attr("dialog", "data-w-modal")).toBe("true");
    expect(open.attr("dialog", "aria-describedby")).toBe("edit-description");
    expect(open.find("[data-slot=dialog-close]")).toHaveLength(0);
    const bare = await renderComponent(Dialog, { id: "edit" });
    expect(bare.attr("dialog", "aria-describedby")).toBeNull();
    const trigger = await renderComponent(DialogTrigger, { for: "edit", variant: "outline" }, { children: "Edit" });
    expect(trigger.attr("button", "commandfor")).toBe("edit");
    expect(trigger.attr("button", "command")).toBe("show-modal");
    expect(trigger.attr("button", "aria-haspopup")).toBe("dialog");
    const close = await renderComponent(DialogClose, { for: "edit" }, { children: "Cancel" });
    expect(close.attr("button", "command")).toBe("close");
  });

  test("an alert dialog does not close on a click outside and focuses cancel", async () => {
    const view = await renderComponent(AlertDialog, { id: "del", size: "sm" });
    expect(view.attr("dialog", "role")).toBe("alertdialog");
    expect(view.attr("dialog", "closedby")).toBe("closerequest");
    expect(view.attr("dialog", "data-size")).toBe("sm");
    const title = await renderComponent(AlertDialogTitle, { for: "del" }, { children: "Sure?" });
    expect(title.attr("h2", "id")).toBe("del-title");
    const cancel = await renderComponent(AlertDialogCancel, { for: "del" }, { children: "Cancel" });
    expect(cancel.attr("button", "autofocus")).not.toBeNull();
    const action = await renderComponent(
      AlertDialogAction,
      { for: "del", variant: "destructive" },
      { children: "Delete" },
    );
    expect(action.attr("button", "command")).toBe("close");
    const submit = await renderComponent(AlertDialogAction, { for: "del", type: "submit" });
    expect(submit.attr("button", "type")).toBe("submit");
    expect(submit.attr("button", "command")).toBeNull();
  });

  test("sheets and drawers sit on their side", async () => {
    for (const side of ["top", "right", "bottom", "left"]) {
      const sheet = await renderComponent(Sheet, { id: "s", side, title: "Filters" });
      expect(sheet.attr("dialog", "data-side")).toBe(side);
      expect(sheet.text("#s-title")).toBe("Filters");
      const drawer = await renderComponent(Drawer, { id: "d", direction: side, title: "Move", description: "Pick" });
      expect(drawer.attr("dialog", "data-direction")).toBe(side);
      expect(drawer.attr("dialog", "aria-describedby")).toBe("d-description");
    }
    const left = await renderComponent(Sheet, { id: "s", side: "left" });
    expect(classes(left, "dialog")).toContain("border-r");
  });
});

describe("form controls on native inputs", () => {
  test("checkbox, switch and radio keep native semantics", async () => {
    const box = await renderComponent(Checkbox, { id: "terms", name: "terms", checked: true });
    expect(box.attr("input", "type")).toBe("checkbox");
    expect(box.attr("input", "checked")).not.toBeNull();
    expect(box.attr("input", "id")).toBe("terms");
    const toggle = await renderComponent(Switch, { id: "mode", size: "sm", disabled: true });
    expect(toggle.attr("input", "role")).toBe("switch");
    expect(toggle.attr("input", "disabled")).not.toBeNull();
    expect(classes(toggle, "input")).toContain("w-6");
    const group = await renderComponent(RadioGroup, { "aria-label": "Plan" });
    expect(group.attr("div", "role")).toBe("radiogroup");
    const radio = await renderComponent(RadioGroupItem, { name: "plan", value: "pro", checked: true, id: "pro" });
    expect(radio.attr("input", "type")).toBe("radio");
    expect(radio.attr("input", "value")).toBe("pro");
  });

  test("progress, slider and select", async () => {
    const bar = await renderComponent(Progress, { value: 40, "aria-label": "Upload" });
    expect(bar.attr("progress", "value")).toBe("40");
    expect(bar.attr("progress", "max")).toBe("100");
    const busy = await renderComponent(Progress, {});
    expect(busy.attr("progress", "value")).toBeNull();
    const slider = await renderComponent(Slider, { value: 30, max: 50, step: 5, "aria-label": "Volume" });
    expect(slider.attr("input", "type")).toBe("range");
    expect(slider.attr("input", "step")).toBe("5");
    const select = await renderComponent(Select, { name: "fruit", size: "sm" }, { children: "<option>A</option>" });
    expect(select.attr("select", "name")).toBe("fruit");
    expect(select.attr("select", "data-size")).toBe("sm");
    const item = await renderComponent(SelectItem, { value: "a", selected: true }, { children: "Apple" });
    expect(item.attr("option", "selected")).not.toBeNull();
    const optgroup = await renderComponent(SelectGroup, { label: "Fruit" });
    expect(optgroup.attr("optgroup", "label")).toBe("Fruit");
  });
});

describe("components on the UI kit", () => {
  test("tabs, accordion, menu, popover and tooltip render the kit's ARIA", async () => {
    const tabs = await renderComponent(
      Tabs,
      {
        id: "t",
        label: "Account",
        tabs: [
          { id: "a", label: "A" },
          { id: "b", label: "B" },
        ],
        defaultValue: "b",
        class: "w-96",
      },
      { children: "x" },
    );
    expect(tabs.attr("#t-b-tab", "aria-selected")).toBe("true");
    expect(classes(tabs, "[data-slot=tabs]")).toContain("w-96");
    const panel = await renderComponent(TabsContent, { tabs: "t", value: "a" });
    expect(panel.attr("[role=tabpanel]", "id")).toBe("t-a");
    const accordion = await renderComponent(Accordion, { id: "faq", type: "multiple" });
    expect(accordion.attr(".ui-accordion", "data-single")).toBeNull();
    const item = await renderComponent(AccordionItem, { value: "q1", title: "Q1", open: true });
    expect(item.attr("#q1-trigger", "aria-expanded")).toBe("true");
    const menu = await renderComponent(DropdownMenu, { id: "m", label: "Open", items: [{ label: "Edit" }] });
    expect(menu.attr("#m-button", "aria-haspopup")).toBe("menu");
    const popover = await renderComponent(Popover, { id: "p", label: "Open", title: "Dimensions" });
    expect(popover.attr("#p", "popover")).not.toBeNull();
    const tooltip = await renderComponent(Tooltip, { id: "tip", content: "Add to library" }, { children: "+" });
    expect(tooltip.text("#tip")).toBe("Add to library");
  });

  test("combobox, command dialog and data table", async () => {
    const combobox = await renderComponent(Combobox, {
      id: "fw",
      label: "Framework",
      options: [{ value: "w", label: "Whippet" }],
    });
    expect(combobox.attr("#fw", "role")).toBe("combobox");
    const command = await renderComponent(CommandDialog, { id: "cmd", items: [{ id: "a", label: "Alpha" }] });
    expect(command.attr("#cmd-dialog", "aria-label")).toBe("Search");
    const table = await renderComponent(DataTable, {
      id: "pay",
      caption: "Payments",
      columns: [{ key: "email", label: "Email", sortable: true }],
      rows: [{ id: 1, email: "a@example.com" }],
    });
    expect(table.text("caption")).toBe("Payments");
  });
});

describe("toasts and forms", () => {
  test("the toaster is a hidden marker for its stylesheet", async () => {
    const view = await renderComponent(Toaster, { position: "top-center", richColors: true });
    expect(view.attr("[data-slot=toaster]", "hidden")).not.toBeNull();
    expect(view.attr("[data-slot=toaster]", "data-toaster-position")).toBe("top-center");
    expect(view.attr("[data-slot=toaster]", "data-toaster-rich")).toBe("true");
  });

  test("a field wires its label, description and message", async () => {
    const view = await renderComponent(
      FormField,
      { name: "email", label: "Email", description: "We never share it.", error: "Enter an email." },
      { children: '<input id="email">' },
    );
    expect(view.attr("label", "for")).toBe("email");
    expect(view.attr("label", "data-error")).toBe("true");
    expect(view.text("#email-description")).toBe("We never share it.");
    expect(view.text("#email-message")).toBe("Enter an email.");
    const clean = await renderComponent(FormField, { name: "name", label: "Name" });
    expect(clean.attr("label", "data-error")).toBeNull();
    expect(clean.text("#name-message")).toBe("");
    expect(clean.find("#name-description")).toHaveLength(0);
  });
});
