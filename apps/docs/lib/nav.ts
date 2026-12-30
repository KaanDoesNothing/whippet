/**
 * The shape of the docs navigation and what a page derives from it: its section, breadcrumbs and the previous
 * and next pages. The navigation itself (which pages, in which order) lives in site.ts; this module only reads it.
 */

/** A link in the sidebar. `groups` nest long lists, such as rule or error pages, under their parent page. */
export interface NavItem {
  readonly title: string;
  readonly path: string;
  readonly groups?: readonly NavGroup[];
}

/** A collapsible list under a sidebar link, for example "1xxx: Indentation" under "Error codes". */
export interface NavGroup {
  readonly title: string;
  readonly items: readonly NavItem[];
}

/** A labeled sidebar section such as "Guides". `primary` sections also get a link in the header. */
export interface NavSection {
  readonly title: string;
  readonly items: readonly NavItem[];
  /** Header label, when the section appears in the header, for example "Docs" for "Start". */
  readonly header?: string;
}

/** Where a page sits in the navigation. */
export interface PageLinks {
  /** Title of the sidebar section that holds the page, or `null` for pages outside the sidebar. */
  readonly section: string | null;
  /** Pages between the section and this page, for breadcrumbs: for example the ESLint page for a rule page. */
  readonly parents: readonly NavItem[];
  readonly prev: NavItem | null;
  readonly next: NavItem | null;
}

/** One header link: the first page of a section. */
export interface HeaderLink {
  readonly title: string;
  readonly path: string;
  /** The section it opens; the link is marked current on every page of that section. */
  readonly section: string;
}

interface Placed {
  readonly item: NavItem;
  readonly section: string;
  readonly parents: readonly NavItem[];
}

/** Every page in reading order, children right after their parent. */
function flatten(nav: readonly NavSection[]): Placed[] {
  const out: Placed[] = [];
  for (const section of nav) {
    for (const item of section.items) {
      out.push({ item, section: section.title, parents: [] });
      for (const group of item.groups ?? []) {
        for (const child of group.items) out.push({ item: child, section: section.title, parents: [item] });
      }
    }
  }
  return out;
}

/**
 * Finds a page's section, parents and neighbours in reading order.
 *
 * @example
 * pageLinks(nav, "/guides/layouts"); // { section: "Guides", parents: [], prev: { title: "Pages and routing", ... }, ... }
 */
export function pageLinks(nav: readonly NavSection[], path: string): PageLinks {
  const order = flatten(nav);
  const index = order.findIndex((placed) => placed.item.path === path);
  const here = order[index];
  if (!here) return { section: null, parents: [], prev: null, next: null };
  return {
    section: here.section,
    parents: here.parents,
    prev: order[index - 1]?.item ?? null,
    next: order[index + 1]?.item ?? null,
  };
}

/**
 * The header's section links, from the sections that set `header`.
 *
 * @example
 * headerLinks(nav); // [{ title: "Docs", path: "/what-it-is", section: "Start" }, ...]
 */
export function headerLinks(nav: readonly NavSection[]): HeaderLink[] {
  return nav.flatMap((section) => {
    const first = section.items[0];
    return section.header !== undefined && first
      ? [{ title: section.header, path: first.path, section: section.title }]
      : [];
  });
}

/**
 * Whether a sidebar group holds the current page, so it starts open.
 *
 * @example
 * groupHolds(group, "/errors/whip1001"); // true for the 1xxx group
 */
export const groupHolds = (group: NavGroup, path: string): boolean => group.items.some((item) => item.path === path);
