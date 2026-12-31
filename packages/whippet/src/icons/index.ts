/**
 * `whippet-lang/icons`: the `Icon` component (decision 0463). It inlines an icon of an installed Iconify set as
 * `<svg>`, at build time: the loader checks every `Icon(name="set:icon")` of a template, reports a misspelled name
 * as WHIP3020 with the closest one, and puts the icons the template uses into its compiled module. Nothing runs in
 * the browser.
 *
 * @example
 * ```whip
 * @import { Icon } from "whippet-lang/icons"
 *
 * button(type="submit")
 *   Icon(name="lucide:check")
 *   | Save
 * a(href="/settings")
 *   Icon(name="lucide:settings" size={20} label="Settings")
 * ```
 */
import { component } from "../server/component";
import { escape } from "../server/escape";
import { iconData } from "./registry";

export type { IconData } from "./sets";

/**
 * Props of {@link Icon}.
 *
 * @example
 * ```ts
 * const props: IconProps = { name: "lucide:check", size: 20, label: "Done" };
 * ```
 */
export interface IconProps {
  /** `set:icon`, as on icones.js.org, written in quotes: `"lucide:check"`. The set's package must be installed. */
  readonly name: string;
  /** Width and height: a number of pixels or a CSS length. Default `"1em"`, the size of the text around it. */
  readonly size?: number | string;
  /**
   * What the icon means, for screen readers, when nothing else says it: the icon then gets `role="img"` and this
   * `aria-label`. Without it the icon is decoration and hidden from them (`aria-hidden="true"`).
   */
  readonly label?: string;
  /** Classes for the `<svg>`. */
  readonly class?: string;
}

/** A CSS length: a number with an optional unit, nothing that could leave the attribute. */
const LENGTH = /^\d+(?:\.\d+)?(?:px|em|rem|%|ex|ch|vw|vh)?$/;

/**
 * The `<svg>` of a recorded icon. Throws a `TypeError` when the icon is not recorded, which means the template was
 * not compiled by the Whippet loader.
 *
 * @example
 * ```ts
 * iconSvg({ name: "lucide:check", size: 16 }); // '<svg xmlns="http://www.w3.org/2000/svg" width="16" ...'
 * ```
 */
export function iconSvg(props: IconProps): string {
  const icon = iconData(props.name);
  if (icon === undefined) {
    throw new TypeError(
      `Icon ${JSON.stringify(props.name)} is not compiled in. Write its name in quotes in a .whip template ` +
        `(Icon(name="lucide:check")) and load the template through the Whippet loader.`,
    );
  }
  const size = props.size === undefined ? "1em" : String(props.size);
  if (!LENGTH.test(size)) throw new TypeError(`Icon size ${JSON.stringify(size)} must be a number or a CSS length.`);
  const label = props.label === undefined || props.label === "" ? null : props.label;
  const access = label === null ? ' aria-hidden="true"' : ` role="img" aria-label="${escape(label)}"`;
  const classes = props.class === undefined || props.class === "" ? "" : ` class="${escape(props.class)}"`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${String(icon.width)} ${String(icon.height)}" focusable="false"${access}${classes}>` +
    `${icon.body}</svg>`
  );
}

/**
 * Inlines an icon as `<svg>`, sized to the text by default and coloured with `currentColor`.
 *
 * @example
 * ```whip
 * @import { Icon } from "whippet-lang/icons"
 *
 * Icon(name="lucide:triangle-alert" size={24} label="Warning" class="text-amber-600")
 * ```
 */
export const Icon = component<IconProps>({
  name: "Icon",
  id: "whippet-lang/icons#Icon",
  render: (props) => Promise.resolve(iconSvg(props)),
});
