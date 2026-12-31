/**
 * How a component's code reads its props (decisions 0651 and 0652). Most props are read by their own name. `class`
 * and `for` are reserved words in JavaScript, so the component reads them as `className` and `htmlFor`, the names
 * React and the DOM give them; callers still write `class="..."` and `for="..."`.
 */
import type { File, Prop } from "./ast";

/** The props whose names cannot be variables, and the names the component's code reads them by. */
const RENAMED: Readonly<Record<string, string>> = { class: "className", for: "htmlFor" };

/**
 * The variable a prop is read through inside its component.
 *
 * @example
 * ```ts
 * propLocal("class"); // "className"
 * propLocal("title"); // "title"
 * ```
 */
export function propLocal(name: string): string {
  return RENAMED[name] ?? name;
}

/**
 * The destructuring entry of one prop, without its default: `title`, `class: className` or `...attrs`.
 *
 * @example
 * ```ts
 * propPattern({ name: "class", ... }); // "class: className"
 * ```
 */
export function propPattern(prop: Pick<Prop, "name" | "rest">): string {
  if (prop.rest === true) return `...${prop.name}`;
  const local = propLocal(prop.name);
  return local === prop.name ? prop.name : `${prop.name}: ${local}`;
}

/**
 * The bindable props of a client component (decision 0671): a prop `name` with a declared `on:namechange` event, in a
 * file with `@client` and without `@server`. In browser code such a prop is client state: it starts from the
 * caller's value, a handler may change it, and a caller's `bind:name` keeps it in step both ways.
 *
 * @example
 * ```ts
 * bindableProps(file); // Set { "open" } for `open: boolean = false` and `on:openchange: boolean`
 * ```
 */
export function bindableProps(file: File): Set<string> {
  const events = new Set((file.props?.events ?? []).map((event) => event.name));
  const found = new Set<string>();
  if (file.client === null || file.server !== null) return found;
  for (const prop of file.props?.props ?? []) {
    if (prop.rest !== true && events.has(`${prop.name}change`) && propLocal(prop.name) === prop.name)
      found.add(prop.name);
  }
  return found;
}
