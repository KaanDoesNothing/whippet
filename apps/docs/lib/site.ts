/**
 * The docs site's pages and navigation. Prose pages are Markdown in the `docs` collection
 * (`app/content/docs`, decision 0281): their titles and descriptions are their frontmatter, so this file only says
 * in which order they appear. Pages built from data (error codes, lint rules) and the few `.whip` pages are listed
 * here with their own titles.
 */
import { content, type ContentEntry } from "whippet-lang/content";
import { DIAGNOSTIC_CODES, type DiagnosticCode } from "../../../packages/whippet/src/compiler/diagnostics";
import { apiEntries, apiPath } from "./api-pages";
import { errorRanges } from "./error-ranges";
import { errorDocs } from "./errors";
import { loadLintRules } from "./lint-rules";
import { pageLinks, type NavItem, type NavSection, type PageLinks } from "./nav";
import { DOCS_ROOT } from "./paths";
import type { TocEntry } from "./toc";

export type { NavGroup, NavItem, NavSection, PageLinks } from "./nav";
export type { TocEntry } from "./toc";

/** Rules of `eslint-plugin-whippet`, from its metadata, or `null` while the plugin has no entry point. */
export const lintRules = await loadLintRules(DOCS_ROOT);

/** One page of the site. */
export interface SitePage {
  /** URL path, for example `/reference/elements`. `/` is the home page. */
  readonly path: string;
  readonly title: string;
  readonly description: string;
  /** The file that holds the page's words, relative to the repository root, for "Edit this page". */
  readonly source: string;
}

/** What the docs frame around a page (sidebar, breadcrumbs, "On this page", footer links) needs to know. */
export interface DocsChrome {
  readonly title: string;
  readonly path: string;
  readonly nav: readonly NavSection[];
  /** The page's section, breadcrumbs and previous and next pages, from `nav`. */
  readonly links: PageLinks;
  /** The page's `h2` and `h3` headings, for "On this page". */
  readonly toc: readonly TocEntry[];
  /** Link to edit the page source. */
  readonly editUrl: string;
  /** The page as Markdown, for "View as Markdown". */
  readonly markdownHref: string;
}

/** Frontmatter every page of the `docs` collection has. */
export interface DocsData {
  readonly title: string;
  readonly description: string;
}

declare module "whippet-lang/content" {
  interface ContentCollections {
    docs: DocsData;
  }
}

/** Loads the `docs` collection: `content("docs")` inside the app, `loadCollection` in plain scripts. */
export type DocsLoader = () => Promise<readonly ContentEntry<unknown>[]>;

const errorPath = (code: DiagnosticCode) => `/errors/${code.toLowerCase()}`;

/** Rule pages live under the ESLint page, for example `/tooling/eslint/no-raw-html`. */
export const rulePath = (name: string) => `/tooling/eslint/${name}`;

/** The `.whip` pages that are not in the collection, with the files that hold their words. */
const WHIP_PAGES: readonly SitePage[] = [
  {
    path: "/",
    title: "Whippet",
    description: "Lean templates. Live by default. An experimental template language for Bun and Elysia.",
    source: "apps/docs/app/pages/index.whip",
  },
  {
    path: "/errors",
    title: "Error codes",
    description: "Every WHIP error code, with a failing example, the reason and the fix.",
    source: "apps/docs/app/pages/errors/index.whip",
  },
  {
    path: "/reference/api",
    title: "API reference",
    description:
      "Every public export of whippet-lang and its companion packages, generated from their types and TSDoc.",
    source: "apps/docs/app/pages/reference/api/index.whip",
  },
  {
    path: "/reference/options",
    title: "Configuration reference",
    description: "Every key of whippet.config.ts and the Elysia plugin, generated from the source's types and TSDoc.",
    source: "packages/whippet/src/elysia.ts",
  },
  {
    path: "/search",
    title: "Search",
    description: "Search the Whippet docs, or browse every page.",
    source: "apps/docs/app/pages/search.whip",
  },
];

/** The title of the error page of `code`, as its page and the sidebar's previous and next links show it. */
export const errorTitle = (code: DiagnosticCode) => `${code}: ${DIAGNOSTIC_CODES[code]}`;

/** Reads a collection entry's title and description, naming the file when one is missing. */
function docsPage(entry: ContentEntry<unknown>): SitePage {
  const data = entry.data;
  const title: unknown = typeof data === "object" && data !== null ? Reflect.get(data, "title") : undefined;
  const description: unknown = typeof data === "object" && data !== null ? Reflect.get(data, "description") : undefined;
  if (typeof title !== "string" || typeof description !== "string") {
    throw new Error(`app/content/docs/${entry.path} needs a string title and description in its frontmatter`);
  }
  return {
    path: `/${entry.slug}`,
    title,
    description,
    source: `apps/docs/app/content/docs/${entry.path}`,
  };
}

/**
 * Every page of the site, in no particular order: the collection, the `.whip` pages, one page per error code and
 * one per lint rule.
 *
 * @example
 * const pages = await sitePages(() => content("docs"));
 */
export async function sitePages(load: DocsLoader): Promise<SitePage[]> {
  return [
    ...(await load()).map(docsPage),
    ...WHIP_PAGES,
    ...errorDocs.map((error) => ({
      path: errorPath(error.code),
      title: errorTitle(error.code),
      description: error.summary,
      // Error pages share one template; their words live in the data file.
      source: "apps/docs/lib/errors.ts",
    })),
    ...apiEntries().map((entry) => ({
      path: apiPath(entry.slug),
      title: entry.specifier,
      description: `Every export of ${entry.specifier}, generated from its types and TSDoc.`,
      // The page's words are the entry point's own TSDoc.
      source: entry.source,
    })),
    ...(lintRules ?? []).map((rule) => ({
      path: rulePath(rule.name),
      title: `whippet/${rule.name}`,
      description: rule.description,
      // Rule pages come from the rule's own metadata.
      source: `packages/eslint-plugin-whippet/src/rules/${rule.name}.ts`,
    })),
  ];
}

/**
 * The sidebar, in learning order: start, the guides in groups, UI components, cookbook, concepts, reference,
 * tooling, errors, the playground, "coming from", contributing and the project.
 * Sections with a `header` label also get a link in the site header; the guide groups share one, "Guides", through
 * `part` (decision 0626). Long lists (rules, error codes) are nested under their index page and start collapsed
 * unless they hold the current page. Moving a page between groups never changes its URL.
 */
const NAV: readonly { title: string; header?: string; part?: string; paths: readonly string[] }[] = [
  { title: "Start", header: "Docs", paths: ["/what-it-is", "/getting-started", "/tutorial", "/create-a-project"] },
  {
    title: "Basics",
    header: "Guides",
    part: "Guides",
    paths: [
      "/guides/routing",
      "/guides/layouts",
      "/guides/components",
      "/guides/state-and-loads",
      "/guides/streaming",
      "/guides/forms",
      "/guides/file-uploads",
      "/guides/server-routes",
      "/guides/middleware",
      "/guides/error-pages",
      "/guides/configuration",
      "/guides/runtime-config",
    ],
  },
  {
    title: "UI",
    part: "Guides",
    paths: [
      "/guides/styles",
      "/guides/images-and-assets",
      "/guides/fonts",
      "/guides/icons",
      "/guides/emoji",
      "/guides/color-mode",
      "/guides/animations",
      "/guides/navigation",
      "/guides/tables",
      "/guides/modals-and-toasts",
      "/guides/toasts-and-confirm",
      "/guides/clipboard-and-share",
      "/guides/keyboard-shortcuts",
      "/guides/client-state",
      "/guides/shared-stores",
      "/guides/fetching-data",
    ],
  },
  {
    title: "Real-time",
    part: "Guides",
    paths: [
      "/guides/real-time",
      "/guides/live-queries",
      "/guides/polling",
      "/guides/optimistic-updates",
      "/guides/load-more",
      "/guides/autosaved-drafts",
      "/guides/offline",
    ],
  },
  {
    title: "Data",
    part: "Guides",
    paths: [
      "/guides/database",
      "/guides/models",
      "/guides/queries",
      "/guides/database-performance",
      "/guides/migrations",
      "/guides/seeders-and-factories",
      "/guides/blueprint-apis",
      "/guides/storage",
      "/guides/caching-and-route-rules",
      "/guides/cdn-caching",
    ],
  },
  {
    title: "Auth",
    part: "Guides",
    paths: [
      "/guides/sessions",
      "/guides/accounts",
      "/guides/custom-auth-handlers",
      "/guides/authorization",
      "/guides/api-tokens",
      "/guides/oauth",
      "/guides/content-security-policy",
    ],
  },
  {
    title: "Content",
    part: "Guides",
    paths: [
      "/guides/markdown",
      "/guides/prerendering",
      "/guides/feeds",
      "/guides/static-and-spa",
      "/guides/head-and-seo",
      "/guides/open-graph-images",
      "/guides/internationalization",
      "/guides/formatting",
    ],
  },
  {
    title: "Background work",
    part: "Guides",
    paths: [
      "/guides/scheduled-tasks",
      "/guides/queues-and-jobs",
      "/guides/events",
      "/guides/email",
      "/guides/notifications",
      "/guides/feature-flags",
      "/guides/logging",
      "/guides/maintenance-mode",
    ],
  },
  {
    title: "Developer tools",
    part: "Guides",
    paths: [
      "/guides/testing",
      "/guides/devtools",
      "/guides/generators",
      "/guides/console",
      "/guides/auto-imports",
      "/guides/modules",
      "/guides/layers",
      "/guides/vite",
    ],
  },
  {
    title: "Deploy",
    part: "Guides",
    paths: [
      "/guides/existing-app",
      "/guides/deploying",
      "/guides/scaling",
      "/guides/observability",
      "/guides/performance",
    ],
  },
  {
    title: "UI components",
    paths: [
      "/ui/overview",
      "/ui/tabs",
      "/ui/accordion",
      "/ui/dropdown-menu",
      "/ui/combobox",
      "/ui/tooltip",
      "/ui/popover",
      "/ui/dialog",
      "/ui/data-table",
      "/ui/command-palette",
      "/ui/skeleton",
    ],
  },
  {
    title: "shadcn components",
    paths: [
      "/shadcn/overview",
      "/shadcn/theming",
      "/shadcn/cli",
      "/shadcn/cn",
      "/shadcn/button",
      "/shadcn/badge",
      "/shadcn/card",
      "/shadcn/input",
      "/shadcn/textarea",
      "/shadcn/label",
      "/shadcn/separator",
      "/shadcn/skeleton",
      "/shadcn/alert",
      "/shadcn/avatar",
      "/shadcn/breadcrumb",
      "/shadcn/pagination",
      "/shadcn/table",
      "/shadcn/dialog",
      "/shadcn/alert-dialog",
      "/shadcn/sheet",
      "/shadcn/drawer",
      "/shadcn/checkbox",
      "/shadcn/switch",
      "/shadcn/radio-group",
      "/shadcn/progress",
      "/shadcn/slider",
      "/shadcn/select",
      "/shadcn/tabs",
      "/shadcn/accordion",
      "/shadcn/dropdown-menu",
      "/shadcn/popover",
      "/shadcn/tooltip",
      "/shadcn/combobox",
      "/shadcn/command",
      "/shadcn/data-table",
      "/shadcn/sonner",
      "/shadcn/form",
      "/shadcn/field",
      "/shadcn/toggle",
      "/shadcn/toggle-group",
      "/shadcn/collapsible",
      "/shadcn/aspect-ratio",
      "/shadcn/scroll-area",
      "/shadcn/hover-card",
      "/shadcn/context-menu",
      "/shadcn/menubar",
      "/shadcn/navigation-menu",
      "/shadcn/calendar",
      "/shadcn/date-picker",
      "/shadcn/carousel",
      "/shadcn/chart",
      "/shadcn/resizable",
      "/shadcn/sidebar",
      "/shadcn/input-otp",
    ],
  },
  { title: "Cookbook", paths: ["/cookbook/admin-tour"] },
  { title: "Concepts", paths: ["/concepts/one-click", "/concepts/snapshot", "/concepts/security"] },
  {
    title: "Reference",
    header: "Reference",
    paths: [
      "/reference/file-structure",
      "/reference/elements",
      "/reference/text",
      "/reference/control-flow",
      "/reference/composition",
      "/reference/route",
      "/reference/server",
      "/reference/client",
      "/reference/events-and-bindings",
      "/reference/transitions",
      "/reference/style",
      "/reference/markdown",
      "/reference/options",
      "/reference/context",
      "/reference/api",
      "/reference/cli",
      "/reference/auth",
      "/reference/session",
    ],
  },
  {
    title: "Tooling",
    header: "Tooling",
    paths: ["/tooling/check", "/tooling/format", "/tooling/eslint", "/tooling/editor"],
  },
  { title: "Errors", header: "Errors", paths: ["/errors"] },
  { title: "Playground", paths: ["/playground"] },
  {
    title: "Coming from",
    paths: ["/coming-from/pug", "/coming-from/livewire", "/coming-from/vue", "/coming-from/htmx"],
  },
  {
    title: "Contributing",
    paths: ["/contributing/architecture", "/contributing/syntax-feature", "/contributing/decisions"],
  },
  { title: "Project", paths: ["/about"] },
];

/**
 * The navigation for `pages`. Throws when it names a page that does not exist, and when a docs page is missing from
 * it, so a new Markdown file cannot be forgotten.
 *
 * @example
 * siteNav(await sitePages(() => content("docs")))[0]?.title; // "Start"
 */
export function siteNav(pages: readonly SitePage[]): NavSection[] {
  const byPath = new Map(pages.map((page) => [page.path, page]));
  const item = (path: string): NavItem => {
    const page = byPath.get(path);
    if (!page) throw new Error(`Navigation refers to a missing page: ${path}`);
    return { title: page.title, path };
  };
  /** Rule pages, nested under the ESLint page in the sidebar. */
  const ruleGroups = lintRules
    ? [{ title: `${String(lintRules.length)} rules`, items: lintRules.map((rule) => item(rulePath(rule.name))) }]
    : [];
  // The code alone is the link text; the page says the rest.
  /** Entry point pages, nested under the API reference. */
  const apiGroups = [{ title: "Entry points", items: apiEntries().map((entry) => item(apiPath(entry.slug))) }];
  const errorGroups = errorRanges(errorDocs).map((range) => ({
    title: `${range.label} ${range.title}`,
    items: range.errors.map((error) => ({ title: error.code, path: errorPath(error.code) })),
  }));
  const nav = NAV.map((section): NavSection => {
    const items = section.paths.map((path): NavItem => {
      if (path === "/tooling/eslint") return { ...item(path), groups: ruleGroups };
      if (path === "/errors") return { ...item(path), groups: errorGroups };
      if (path === "/reference/api") return { ...item(path), groups: apiGroups };
      return item(path);
    });
    return {
      title: section.title,
      items,
      ...(section.header === undefined ? {} : { header: section.header }),
      ...(section.part === undefined ? {} : { part: section.part }),
    };
  });
  const listed = new Set(nav.flatMap((section) => section.items.map((entry) => entry.path)));
  const missing = pages.filter((page) => page.source.startsWith("apps/docs/app/content/") && !listed.has(page.path));
  if (missing.length > 0) {
    throw new Error(`Docs pages missing from the navigation in lib/site.ts: ${missing.map((p) => p.path).join(", ")}`);
  }
  return nav;
}

/** The public repository, linked from the header and used for "Edit this page". */
export const REPOSITORY_URL = "https://github.com/KaanDoesNothing/whippet";

/** Edit links open the file on the default branch. `WHIPPET_DOCS_EDIT_BASE` overrides it, for a fork. */
const EDIT_BASE = `${REPOSITORY_URL}/edit/main`;

/**
 * Where a page's "Edit this page" link points: its Markdown or template or, for pages built from data, the data.
 *
 * @example
 * editUrl("apps/docs/app/content/docs/what-it-is.md"); // ".../edit/main/apps/docs/app/content/docs/what-it-is.md"
 */
export function editUrl(source: string): string {
  const base = (Bun.env.WHIPPET_DOCS_EDIT_BASE ?? EDIT_BASE).replace(/\/$/, "");
  return `${base}/${source}`;
}

/** The Markdown copy of a page, written next to it by `lib/finish.ts`: `/index.md` for `/`. */
export const markdownPath = (path: string) => `${path === "/" ? "/index" : path}.md`;

/**
 * Everything the docs frame needs for the page at `path`, with its headings for "On this page".
 *
 * @example
 * const chrome = docsChrome(pages, "/guides/layouts", toc);
 */
export function docsChrome(pages: readonly SitePage[], path: string, toc: readonly TocEntry[]): DocsChrome {
  const page = pages.find((entry) => entry.path === path);
  if (!page) throw new Error(`No docs page at ${path}`);
  const nav = siteNav(pages);
  return {
    title: page.title,
    path,
    nav,
    links: pageLinks(nav, path, new Map(pages.map((entry) => [entry.path, entry.title]))),
    toc,
    editUrl: editUrl(page.source),
    markdownHref: markdownPath(path),
  };
}

/**
 * The `h2` and `h3` headings of a Markdown page, in the shape "On this page" lists them.
 *
 * @example
 * tocOf(entry.headings); // [{ depth: 2, id: "setup", text: "Setup" }]
 */
export function tocOf(headings: readonly { depth: number; id: string; text: string }[]): TocEntry[] {
  return headings.flatMap((heading) =>
    heading.depth === 2 || heading.depth === 3 ? [{ depth: heading.depth, id: heading.id, text: heading.text }] : [],
  );
}

let appPagesCache: Promise<SitePage[]> | null = null;

/**
 * Every page, read once per process inside the app, where `content("docs")` knows the project.
 *
 * @example
 * // in a @route section
 * load pages = appPages()
 */
export function appPages(): Promise<SitePage[]> {
  appPagesCache ??= sitePages(() => content("docs"));
  appPagesCache.catch(() => (appPagesCache = null));
  return appPagesCache;
}

/**
 * The header section of the page at `path`, which the header marks: a guide group's `part`, else its sidebar
 * section, or `null` for pages outside the sidebar.
 *
 * @example
 * sectionOf(nav, "/guides/layouts"); // "Guides", the part its group "Basics" belongs to
 */
export function sectionOf(nav: readonly NavSection[], path: string): string | null {
  const title = pageLinks(nav, path).section;
  const section = nav.find((entry) => entry.title === title);
  return section?.part ?? title;
}
