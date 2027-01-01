/**
 * How a component's code reads its props (decisions 0651 and 0652). Most props are read by their own name. `class`
 * and `for` are reserved words in JavaScript, so the component reads them as `className` and `htmlFor`, the names
 * React and the DOM give them; callers still write `class="..."` and `for="..."`.
 */
import type { File, MarkupNode, Prop } from "./ast";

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
 * Whether a file writes plain `@children` (not in a local component): in a component with a `children:` line, it
 * renders the content that is not a part, so other calls may stand in that content (decision 0690).
 *
 * @example
 * ```ts
 * rendersRest(parse("div\n  @children", "X.whip").file.body); // true
 * ```
 */
export function rendersRest(nodes: readonly MarkupNode[]): boolean {
  return nodes.some((node) => {
    switch (node.kind) {
      case "Children":
        return node.expression === undefined;
      case "Element":
        return rendersRest(node.children);
      case "ComponentCall":
        return rendersRest(node.children) || node.slots.some((slot) => rendersRest(slot.children));
      case "If":
        return node.branches.some((branch) => rendersRest(branch.children));
      case "For":
        return rendersRest(node.children) || rendersRest(node.empty ?? []);
      case "Match":
        return node.cases.some((each) => rendersRest(each.children)) || rendersRest(node.defaultCase ?? []);
      default:
        return false;
    }
  });
}

/**
 * The slot names a component writes with `@render`, anywhere in its markup but inside its local components, which
 * have slots of their own (decision 0851). A caller's `@slot` must name one of them (WHIP3003).
 *
 * @example
 * ```ts
 * renderedSlots(parse("footer\n  @render actions", "Card.whip").file.body); // ["actions"]
 * ```
 */
export function renderedSlots(nodes: readonly MarkupNode[], found = new Set<string>()): string[] {
  for (const node of nodes) {
    switch (node.kind) {
      case "Render":
        found.add(node.name);
        break;
      case "Element":
        renderedSlots(node.children, found);
        break;
      case "ComponentCall":
        // `@render` inside a call's content passes this component's slot on to the callee.
        renderedSlots(node.children, found);
        for (const slot of node.slots) renderedSlots(slot.children, found);
        break;
      case "If":
        for (const branch of node.branches) renderedSlots(branch.children, found);
        break;
      case "For":
        renderedSlots(node.children, found);
        renderedSlots(node.empty ?? [], found);
        break;
      case "Await":
        renderedSlots(node.children, found);
        renderedSlots(node.pending ?? [], found);
        renderedSlots(node.catch?.children ?? [], found);
        break;
      case "Match":
        for (const each of node.cases) renderedSlots(each.children, found);
        renderedSlots(node.defaultCase ?? [], found);
        break;
      default:
        break;
    }
  }
  return [...found];
}

/** The key a parts type carries when the component renders the rest of its content (see {@link rendersRest}). */
export const REST_KEY = "@rest";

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
