/**
 * The entries of the port's menus (decision 0675): DropdownMenu, ContextMenu and Menubar take a list of them, or
 * the same entries written as nested parts (`DropdownMenuItem` and the others, decisions 0690 and 0691), which
 * {@link menuEntries} turns into this list. Adapted from shadcn/ui's menu parts (MIT licence, see ./LICENSE.md).
 */
import type { Content, Part } from "whippet-lang";

/** The attributes of a part's call: its forwarded `on:` handlers and any other attribute. */
type Attrs = Readonly<Record<string, unknown>>;

/** What every entry written as a part carries besides its data: its content in place of `label`, and its call's attributes. */
interface FromPart {
  /** The part's content, rendered in place of `label`. */
  readonly content?: Content | null;
  /** The part's other attributes, spread on its element. */
  readonly attrs?: Attrs;
}

/** An item that runs something: a link with `href`, or a `menuselect` event with `value`. */
export interface MenuItem extends FromPart {
  readonly type?: "item";
  readonly label: string;
  readonly value?: string;
  readonly href?: string;
  readonly shortcut?: string;
  readonly disabled?: boolean;
  readonly variant?: "default" | "destructive";
}

/** An item that is checked or not; it sends `checkedchange` with `{ value, checked }`. */
export interface MenuCheckboxItem extends FromPart {
  readonly type: "checkbox";
  readonly label: string;
  readonly value: string;
  readonly checked?: boolean;
  readonly shortcut?: string;
  readonly disabled?: boolean;
}

/** One choice of a group; it sends `radiochange` with `{ group, value }`. */
export interface MenuRadioItem extends FromPart {
  readonly type: "radio";
  readonly label: string;
  readonly value: string;
  readonly group: string;
  readonly checked?: boolean;
  readonly disabled?: boolean;
  /** The attributes of its `DropdownMenuRadioGroup` call, whose `valuechange` the item sends. */
  readonly groupAttrs?: Attrs;
}

/** A heading inside the menu. */
export interface MenuLabel extends FromPart {
  readonly type: "label";
  readonly label: string;
}

/** A line between groups of items. */
export interface MenuSeparator {
  readonly type: "separator";
}

/** An item that opens a submenu of plain, checkbox and radio items. */
export interface MenuSub extends FromPart {
  readonly type: "sub";
  readonly label: string;
  readonly items: readonly (MenuItem | MenuCheckboxItem | MenuRadioItem | MenuLabel | MenuSeparator)[];
  readonly disabled?: boolean;
}

/**
 * One entry of a menu.
 *
 * @example
 * ```ts
 * const items: MenuEntry[] = [
 *   { label: "Profile", value: "profile", shortcut: "⇧⌘P" },
 *   { type: "separator" },
 *   { type: "checkbox", label: "Status bar", value: "status", checked: true },
 *   { type: "sub", label: "Invite users", items: [{ label: "Email", value: "email" }] },
 * ];
 * ```
 */
export type MenuEntry = MenuItem | MenuCheckboxItem | MenuRadioItem | MenuLabel | MenuSeparator | MenuSub;

/**
 * The checked values of a list of entries, submenus included: checkbox values, and `group:value` for radios.
 *
 * @example
 * ```ts
 * checkedValues([{ type: "checkbox", label: "Bar", value: "bar", checked: true }]); // ["bar"]
 * ```
 */
export function checkedValues(entries: readonly MenuEntry[]): string[] {
  return entries.flatMap((entry) => {
    if (entry.type === "sub") return checkedValues(entry.items);
    if (entry.type === "checkbox" && entry.checked === true) return [entry.value];
    if (entry.type === "radio" && entry.checked === true) return [`${entry.group}:${entry.value}`];
    return [];
  });
}

/** A part of a menu as this module reads it: by the end of its name, so DropdownMenu's and Menubar's parts agree. */
type MenuPart = Part<string, Attrs>;

function isPart(value: unknown): value is MenuPart {
  return typeof value === "object" && value !== null && "name" in value && "props" in value && "attrs" in value;
}

function text(props: Attrs, key: string): string | undefined {
  const value = props[key];
  return typeof value === "string" ? value : undefined;
}

/** `bind:` on a part also binds a native field (decision 0671); a menu item is a button, so only the event counts. */
function withoutFieldBinding(attrs: Attrs): Attrs {
  return Object.fromEntries(Object.entries(attrs).filter(([key]) => key !== "data-w-bind"));
}

type SubEntry = MenuSub["items"][number];

function entriesOf(parts: readonly unknown[], prefix: string, inSub: boolean): MenuEntry[] {
  return parts.filter(isPart).flatMap((part, index): MenuEntry[] => {
    const { props } = part;
    const disabled = props.disabled === true;
    const shortcut = text(props, "shortcut");
    const own = { content: part.content, attrs: withoutFieldBinding(part.attrs) };
    const kind = part.name.replace(/^(?:DropdownMenu|Menubar)/, "");
    switch (kind) {
      case "Item": {
        const href = text(props, "href");
        return [
          {
            label: "",
            value: text(props, "value") ?? "",
            ...(href === undefined ? {} : { href }),
            ...(shortcut === undefined ? {} : { shortcut }),
            disabled,
            variant: props.variant === "destructive" ? "destructive" : "default",
            ...own,
          },
        ];
      }
      case "CheckboxItem": {
        // The menu tells checkbox items apart by value; one written without a value gets its own.
        const value = text(props, "value") ?? "";
        return [
          {
            type: "checkbox",
            label: "",
            value: value === "" ? `${prefix}check-${String(index)}` : value,
            checked: props.checked === true,
            ...(shortcut === undefined ? {} : { shortcut }),
            disabled,
            ...own,
          },
        ];
      }
      case "RadioGroup": {
        const group = `${prefix}${String(index)}`;
        const chosen = text(props, "value");
        return part.children.filter(isPart).map((radio) => ({
          type: "radio",
          label: "",
          value: text(radio.props, "value") ?? "",
          group,
          checked: text(radio.props, "value") === chosen,
          disabled: radio.props.disabled === true,
          content: radio.content,
          attrs: withoutFieldBinding(radio.attrs),
          groupAttrs: withoutFieldBinding(part.attrs),
        }));
      }
      case "Label":
        return [{ type: "label", label: "", ...own }];
      case "Separator":
        return [{ type: "separator" }];
      case "Group":
        return entriesOf(part.children, `${prefix}${String(index)}-`, inSub);
      case "Sub": {
        if (inSub) return [];
        const trigger = part.children.filter(isPart).find((child) => child.name.endsWith("SubTrigger"));
        const content = part.children.filter(isPart).find((child) => child.name.endsWith("SubContent"));
        const items = entriesOf(content?.children ?? [], `${prefix}${String(index)}-`, true).filter(
          (entry): entry is SubEntry => entry.type !== "sub",
        );
        return [
          {
            type: "sub",
            label: "",
            items,
            disabled: trigger?.props.disabled === true,
            content: trigger?.content ?? null,
            attrs: withoutFieldBinding(trigger?.attrs ?? {}),
          },
        ];
      }
      default:
        return [];
    }
  });
}

/**
 * The entries of a menu written as parts (decision 0691), after the ones given as `items`. Groups are flattened;
 * a radio group's items share a generated group name and its attributes; a submenu inside a submenu is left out,
 * as menus have one level of them.
 *
 * @example
 * ```ts
 * // In DropdownMenu.whip, whose `children:` line lists the parts:
 * const entries = menuEntries(children, items);
 * ```
 */
export function menuEntries(parts: readonly unknown[], items: readonly MenuEntry[] = []): MenuEntry[] {
  return [...items, ...entriesOf(parts, "radio-", false)];
}
