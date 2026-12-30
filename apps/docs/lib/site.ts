/**
 * The docs site's page list and the props every page template receives.
 *
 * Pages are `.whip` files under `src/pages`. This file only says where each one is served and how it appears
 * in the navigation, so moving a page to Markdown later means changing its `source`, not the build.
 */
import { DIAGNOSTIC_CODES, type DiagnosticCode } from "../../../packages/whippet/src/compiler/diagnostics";
import { errorRanges, type ErrorRange } from "./error-ranges";
import { errorDocs, type ErrorDoc } from "./errors";
import { grammarScopes } from "./grammar-scopes";
import { loadLintRules, type LintRuleDoc } from "./lint-rules";
import type { NavItem, NavSection, PageLinks } from "./nav";
import type { TocEntry } from "./toc";

export type { NavGroup, NavItem, NavSection, PageLinks } from "./nav";
export type { TocEntry } from "./toc";

/** One page of the site. */
export interface PageEntry {
  /** URL path without extension, for example `/reference/elements`. `/` is the home page. */
  readonly path: string;
  /** Template under `src/`, for example `pages/reference/Elements.whip`. */
  readonly source: string;
  readonly title: string;
  readonly description: string;
  /** Set for error pages, which share one template. */
  readonly error?: ErrorDoc;
  /** Set for ESLint rule pages, which share one template. */
  readonly rule?: LintRuleDoc;
}

/**
 * Everything a page template can use. Functions are fine here: pages render in the build process,
 * never in a browser, so props are not serialized.
 */
export interface PageProps {
  readonly title: string;
  readonly description: string;
  readonly path: string;
  readonly nav: readonly NavSection[];
  /** The page's section, breadcrumbs and previous and next pages, from `nav`. */
  readonly links: PageLinks;
  /** The page's `h2` and `h3` headings, for "On this page". Empty on the first of the two renders. */
  readonly toc: readonly TocEntry[];
  /** Link to edit the page source. */
  readonly editUrl: string;
  /** Highlighted HTML of `src/samples/<name>.whip`, checked by the compiler during the build. */
  readonly sample: (name: string) => string;
  /** Highlighted HTML that `src/samples/<name>.whip` renders to. */
  readonly output: (name: string) => string;
  /** The compiler's diagnostics for a sample, as plain text. */
  readonly message: (name: string) => string;
  /** Highlighted HTML of a non-template file under `src/samples`, for example `start/server.ts`. */
  readonly snippet: (file: string) => string;
  readonly error: ErrorDoc | null;
  readonly errors: readonly ErrorDoc[];
  /** The error docs grouped by range (1xxx, 2xxx, ...), for the error index. */
  readonly errorRanges: readonly ErrorRange[];
  readonly rule: LintRuleDoc | null;
  /** Rules of `eslint-plugin-whippet`, from its metadata, or `null` while the plugin has no entry point. */
  readonly lintRules: readonly LintRuleDoc[] | null;
  /** Every scope name the `.whip` grammar assigns, for theme authors. */
  readonly grammarScopes: readonly string[];
}

/** Loaded once per build; see lint-rules.ts for why it may be `null`. */
export const lintRules = await loadLintRules(import.meta.dir);

export { grammarScopes };

const errorPath = (code: DiagnosticCode) => `/errors/${code.toLowerCase()}`;

/** Rule pages live under the ESLint page, for example `/tooling/eslint/no-raw-html`. */
export const rulePath = (name: string) => `/tooling/eslint/${name}`;

/** Every page, in navigation order. */
export const pages: readonly PageEntry[] = [
  {
    path: "/",
    source: "pages/Home.whip",
    title: "Whippet",
    description: "Lean templates. Live by default. An experimental template language for Bun and Elysia.",
  },
  {
    path: "/what-it-is",
    source: "pages/WhatItIs.whip",
    title: "What it is, and when not to use it",
    description: "What Whippet is for, what it is not for, and how far along it is.",
  },
  {
    path: "/getting-started",
    source: "pages/GettingStarted.whip",
    title: "Getting started",
    description: "What works in milestone 1 and how to try it from the repository.",
  },
  {
    path: "/create-a-project",
    source: "pages/CreateProject.whip",
    title: "Create a project",
    description: "create-whippet: the minimal, content and app templates, the questions it asks and its flags.",
  },
  {
    path: "/guides/routing",
    source: "pages/guides/Routing.whip",
    title: "Pages and routing",
    description: "File names as URLs, params and query schemas, loads, notFound, 404.whip, catch-alls and route order.",
  },
  {
    path: "/guides/layouts",
    source: "pages/guides/Layouts.whip",
    title: "Layouts",
    description: "_layout.whip, @children, nesting, protecting a folder, and the order in which layouts run.",
  },
  {
    path: "/guides/styles",
    source: "pages/guides/Styles.whip",
    title: "Styles",
    description:
      "Scoped @style sections, global styles, SCSS, Sass, Less, PostCSS, stylesheet imports and Tailwind CSS.",
  },
  {
    path: "/guides/markdown",
    source: "pages/guides/MarkdownContent.whip",
    title: "Markdown and content",
    description:
      ".md pages, frontmatter, the page prop of layouts, components in Markdown, collections, @markdown and raw HTML.",
  },
  {
    path: "/guides/prerendering",
    source: "pages/guides/Prerendering.whip",
    title: "Prerendering",
    description:
      "whippet build --prerender: which pages become HTML files, routes, crawling, and how start serves them.",
  },
  {
    path: "/guides/server-routes",
    source: "pages/guides/ServerRoutes.whip",
    title: "Server routes",
    description: "JSON endpoints as files under app/api: methods, defineRoute with t schemas, status codes and errors.",
  },
  {
    path: "/guides/middleware",
    source: "pages/guides/Middleware.whip",
    title: "Middleware",
    description: "app/middleware and _middleware.ts: redirects, early answers, headers, and the order they run in.",
  },
  {
    path: "/guides/error-pages",
    source: "pages/guides/ErrorPages.whip",
    title: "Error pages",
    description: "404.whip and error.whip: where they apply, their props, production and development, and fallbacks.",
  },
  {
    path: "/guides/head-and-seo",
    source: "pages/guides/HeadAndSeo.whip",
    title: "Head and SEO",
    description:
      "Titles, descriptions, Open Graph tags and canonical links from @route loads, site.url and sitemap.xml.",
  },
  {
    path: "/guides/sessions",
    source: "pages/guides/Sessions.whip",
    title: "Sessions and sign-in",
    description: "Session stores, a complete sign-in, requireSession and requireRole, rolling sessions and the cookie.",
  },
  {
    path: "/guides/oauth",
    source: "pages/guides/OAuth.whip",
    title: "Sign in with GitHub or Google",
    description: "whippet-lang-oauth: GitHub, Google and OpenID Connect sign-in with PKCE, state and ID token checks.",
  },
  {
    path: "/guides/configuration",
    source: "pages/guides/Configuration.whip",
    title: "Configuration",
    description: "whippet.config.ts and defineConfig: every option, the secret and key rotation.",
  },
  {
    path: "/guides/existing-app",
    source: "pages/guides/ExistingApp.whip",
    title: "Adding Whippet to an existing Elysia app",
    description: "Mount pages, layouts and sessions in an app that already has its own server.ts.",
  },
  {
    path: "/guides/deploying",
    source: "pages/guides/Deploying.whip",
    title: "Deploying",
    description: "whippet build, what dist/ holds, whippet start and the environment variables.",
  },
  {
    path: "/guides/performance",
    source: "pages/guides/Performance.whip",
    title: "Performance",
    description: "What the benchmarks measure and their numbers, response compression, ETags and Cache-Control.",
  },
  {
    path: "/reference/file-structure",
    source: "pages/reference/FileStructure.whip",
    title: "File structure",
    description: "Sections, indentation, comments, @import and @props.",
  },
  {
    path: "/reference/elements",
    source: "pages/reference/Elements.whip",
    title: "Elements and attributes",
    description: "Elements, classes, ids, attributes, conditional classes, style properties and spreads.",
  },
  {
    path: "/reference/text",
    source: "pages/reference/Text.whip",
    title: "Text and expressions",
    description: "Inline text, text lines, text blocks, interpolation, escaping and @html.",
  },
  {
    path: "/reference/control-flow",
    source: "pages/reference/ControlFlow.whip",
    title: "Control flow",
    description: "@if, @for with @empty, @match and @let.",
  },
  {
    path: "/reference/composition",
    source: "pages/reference/Composition.whip",
    title: "Composition",
    description: "Components, @children, @slot and @render, @component and @doctype.",
  },
  {
    path: "/reference/cli",
    source: "pages/reference/Cli.whip",
    title: "The whippet command",
    description: "whippet dev, build, start, check, types and fmt: options, exit codes and environment variables.",
  },
  {
    path: "/reference/auth",
    source: "pages/reference/Auth.whip",
    title: "whippet-lang/auth",
    description: "requireSession, requireRole, hashPassword, verifyPassword, rateLimit and Forbidden.",
  },
  {
    path: "/reference/session",
    source: "pages/reference/SessionModule.whip",
    title: "whippet-lang/session",
    description: "sqliteStore, memoryStore, custom session stores and the session types.",
  },
  {
    path: "/tooling/check",
    source: "pages/tooling/Check.whip",
    title: "whippet check",
    description: "Type checking for templates, and typed props for TypeScript files that render them.",
  },
  {
    path: "/tooling/format",
    source: "pages/tooling/Format.whip",
    title: "Formatting",
    description: "whippet fmt and the Prettier plugin: one canonical layout for every .whip file.",
  },
  {
    path: "/tooling/eslint",
    source: "pages/tooling/Eslint.whip",
    title: "ESLint plugin",
    description: "Setup, the recommended config, and every rule of eslint-plugin-whippet.",
  },
  ...(lintRules ?? []).map((rule): PageEntry => ({
    path: rulePath(rule.name),
    source: "pages/tooling/LintRule.whip",
    title: `whippet/${rule.name}`,
    description: rule.description,
    rule,
  })),
  {
    path: "/tooling/editor",
    source: "pages/tooling/Editor.whip",
    title: "Editor and highlighting",
    description: "Syntax highlighting for .whip files in VS Code, Shiki and other TextMate editors.",
  },
  {
    path: "/errors",
    source: "pages/errors/Index.whip",
    title: "Error codes",
    description: "Every WHIP error code, with a failing example, the reason and the fix.",
  },
  ...errorDocs.map((error): PageEntry => ({
    path: errorPath(error.code),
    source: "pages/errors/ErrorPage.whip",
    title: `${error.code}: ${DIAGNOSTIC_CODES[error.code]}`,
    description: error.summary,
    error,
  })),
  {
    path: "/concepts/one-click",
    source: "pages/concepts/OneClick.whip",
    title: "One click, browser to server and back",
    description: "What happens when a visitor clicks a live component: the request, the checks and the answer.",
  },
  {
    path: "/concepts/snapshot",
    source: "pages/concepts/Snapshot.whip",
    title: "The snapshot",
    description: "How a live component keeps its state: signed, not encrypted, and replayable until it expires.",
  },
  {
    path: "/concepts/security",
    source: "pages/concepts/Security.whip",
    title: "Security model",
    description: "The threat model so far: escaping, cross-site checks, keys, session cookies, rate limits and replay.",
  },
  {
    path: "/about",
    source: "pages/About.whip",
    title: "About this site",
    description: "How this site is built, and why it is an experiment.",
  },
  {
    path: "/search",
    source: "pages/Search.whip",
    title: "Search",
    description: "Search the Whippet docs, or browse every page.",
  },
];

const navItem = (path: string): NavItem => {
  const page = pages.find((entry) => entry.path === path);
  if (!page) throw new Error(`Navigation refers to a missing page: ${path}`);
  return { title: page.title, path };
};

/** Rule pages, nested under the ESLint page in the sidebar. */
const ruleGroups = lintRules
  ? [
      {
        title: `${String(lintRules.length)} rules`,
        items: lintRules.map((rule) => ({ title: rule.name, path: rulePath(rule.name) })),
      },
    ]
  : [];

/** Error pages, nested under the error index by range. The code alone is the link text; the page says the rest. */
const errorGroups = errorRanges(errorDocs).map((range) => ({
  title: `${range.label} ${range.title}`,
  items: range.errors.map((error) => ({ title: error.code, path: errorPath(error.code) })),
}));

/**
 * The sidebar, in learning order: start, guides, concepts, reference, tooling, errors, project.
 * Sections with a `header` label also get a link in the site header. Long lists (rules, error codes) are
 * nested under their index page and start collapsed unless they hold the current page.
 */
export const nav: readonly NavSection[] = [
  { title: "Start", header: "Docs", items: ["/what-it-is", "/getting-started", "/create-a-project"].map(navItem) },
  {
    title: "Guides",
    header: "Guides",
    items: [
      "/guides/routing",
      "/guides/layouts",
      "/guides/styles",
      "/guides/markdown",
      "/guides/prerendering",
      "/guides/server-routes",
      "/guides/middleware",
      "/guides/error-pages",
      "/guides/head-and-seo",
      "/guides/sessions",
      "/guides/oauth",
      "/guides/configuration",
      "/guides/existing-app",
      "/guides/deploying",
      "/guides/performance",
    ].map(navItem),
  },
  { title: "Concepts", items: ["/concepts/one-click", "/concepts/snapshot", "/concepts/security"].map(navItem) },
  {
    title: "Reference",
    header: "Reference",
    items: [
      "/reference/file-structure",
      "/reference/elements",
      "/reference/text",
      "/reference/control-flow",
      "/reference/composition",
      "/reference/cli",
      "/reference/auth",
      "/reference/session",
    ].map(navItem),
  },
  {
    title: "Tooling",
    header: "Tooling",
    items: ["/tooling/check", "/tooling/format", "/tooling/eslint", "/tooling/editor"].map((path) =>
      path === "/tooling/eslint" ? { ...navItem(path), groups: ruleGroups } : navItem(path),
    ),
  },
  { title: "Errors", header: "Errors", items: [{ ...navItem("/errors"), groups: errorGroups }] },
  { title: "Project", items: ["/about"].map(navItem) },
];

/** The public repository, linked from the header and used for "Edit this page". */
export const REPOSITORY_URL = "https://github.com/KaanDoesNothing/whippet";

/** Edit links open the file on the default branch. `WHIPPET_DOCS_EDIT_BASE` overrides it, for a fork. */
const EDIT_BASE = `${REPOSITORY_URL}/edit/main`;

/**
 * Where a page's "Edit this page" link points: its template or, for pages built from data, the data file.
 *
 * @example
 * editUrl(pages[1]); // ".../edit/main/apps/docs/src/pages/WhatItIs.whip"
 */
export function editUrl(page: PageEntry): string {
  const base = (Bun.env.WHIPPET_DOCS_EDIT_BASE ?? EDIT_BASE).replace(/\/$/, "");
  // Error pages share one template; their words live in the data file. Rule pages come from rule metadata.
  if (page.error) return `${base}/apps/docs/lib/errors.ts`;
  if (page.rule) return `${base}/packages/eslint-plugin-whippet/src/rules/${page.rule.name}.ts`;
  return `${base}/apps/docs/src/${page.source}`;
}

/** Output file for a page, relative to `dist/`: `/` is `index`, others keep their path. */
export const outputName = (path: string) => (path === "/" ? "index" : path.slice(1));
