/**
 * The entries of the port's menus (decision 0675): DropdownMenu, ContextMenu and Menubar take a list of them.
 * Adapted from shadcn/ui's menu parts (MIT licence, see ./LICENSE.md).
 */

/** An item that runs something: a link with `href`, or a `menuselect` event with `value`. */
export interface MenuItem {
  readonly type?: "item";
  readonly label: string;
  readonly value?: string;
  readonly href?: string;
  readonly shortcut?: string;
  readonly disabled?: boolean;
  readonly variant?: "default" | "destructive";
}

/** An item that is checked or not; it sends `checkedchange` with `{ value, checked }`. */
export interface MenuCheckboxItem {
  readonly type: "checkbox";
  readonly label: string;
  readonly value: string;
  readonly checked?: boolean;
  readonly shortcut?: string;
  readonly disabled?: boolean;
}

/** One choice of a group; it sends `radiochange` with `{ group, value }`. */
export interface MenuRadioItem {
  readonly type: "radio";
  readonly label: string;
  readonly value: string;
  readonly group: string;
  readonly checked?: boolean;
  readonly disabled?: boolean;
}

/** A heading inside the menu. */
export interface MenuLabel {
  readonly type: "label";
  readonly label: string;
}

/** A line between groups of items. */
export interface MenuSeparator {
  readonly type: "separator";
}

/** An item that opens a submenu of plain, checkbox and radio items. */
export interface MenuSub {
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
