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

/** A labeled sidebar section such as "Guides". Sections with a `header` label also get a link in the header. */
export interface NavSection {
  readonly title: string;
  readonly items: readonly NavItem[];
  /** Header label, when the section appears in the header, for example "Docs" for "Start". */
  readonly header?: string;
  /**
   * The header section this one belongs to, for groups that share one header link: the guide groups ("Basics",
   * "Data", ...) are all part of "Guides".
   */
  readonly part?: string;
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
 * Finds a page's section, parents and neighbours in reading order. Sidebar titles can be short (an error page is
 * listed by its code alone), so `titles` may give the full page titles for the previous and next links.
 *
 * @example
 * pageLinks(nav, "/guides/layouts"); // { section: "Guides", parents: [], prev: { title: "Pages and routing", ... }, ... }
 */
export function pageLinks(
  nav: readonly NavSection[],
  path: string,
  titles: ReadonlyMap<string, string> = new Map(),
): PageLinks {
  const order = flatten(nav);
  const index = order.findIndex((placed) => placed.item.path === path);
  const here = order[index];
  if (!here) return { section: null, parents: [], prev: null, next: null };
  const full = (item: NavItem | undefined): NavItem | null =>
    item ? { title: titles.get(item.path) ?? item.title, path: item.path } : null;
  return {
    section: here.section,
    parents: here.parents,
    prev: full(order[index - 1]?.item),
    next: full(order[index + 1]?.item),
  };
}
