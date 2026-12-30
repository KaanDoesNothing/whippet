/**
 * The docs site's page list and the props every page template receives.
 *
 * Pages are `.whip` files under `src/pages`. This file only says where each one is served and how it appears
 * in the navigation, so moving a page to Markdown later means changing its `source`, not the build.
 */
import { DIAGNOSTIC_CODES, type DiagnosticCode } from "../../../packages/whippet/src/compiler/diagnostics";
import { errorDocs, type ErrorDoc } from "./errors";
import { grammarScopes } from "./grammar-scopes";
import { loadLintRules, type LintRuleDoc } from "./lint-rules";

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

export interface NavItem {
  readonly title: string;
  readonly path: string;
}

export interface NavSection {
  readonly title: string;
  readonly items: readonly NavItem[];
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
  /** Link to edit the page source, or `null` when no repository URL is configured. */
  readonly editUrl: string | null;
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
    path: "/about",
    source: "pages/About.whip",
    title: "About this site",
    description: "How this site is built, and why it is an experiment.",
  },
];

const navItem = (path: string): NavItem => {
  const page = pages.find((entry) => entry.path === path);
  if (!page) throw new Error(`Navigation refers to a missing page: ${path}`);
  return { title: page.title, path };
};

/** The sidebar. Error and rule pages are reached from their index pages, so they stay out of it. */
export const nav: readonly NavSection[] = [
  { title: "Start", items: ["/what-it-is", "/getting-started"].map(navItem) },
  {
    title: "Reference",
    items: [
      "/reference/file-structure",
      "/reference/elements",
      "/reference/text",
      "/reference/control-flow",
      "/reference/composition",
    ].map(navItem),
  },
  {
    title: "Tooling",
    items: ["/tooling/check", "/tooling/format", "/tooling/eslint", "/tooling/editor"].map(navItem),
  },
  { title: "Errors", items: ["/errors"].map(navItem) },
  { title: "Project", items: ["/about"].map(navItem) },
];

/**
 * Where the "Edit this page" link points, for example `https://github.com/owner/whippet/edit/main`.
 * There is no public repository yet, so the link is hidden unless `WHIPPET_DOCS_EDIT_BASE` is set.
 */
export function editUrl(page: PageEntry): string | null {
  const base = Bun.env.WHIPPET_DOCS_EDIT_BASE;
  if (!base) return null;
  // Error pages share one template; their words live in the data file.
  const file = page.error ? "lib/errors.ts" : `src/${page.source}`;
  return `${base.replace(/\/$/, "")}/apps/docs/${file}`;
}

/** Output file for a page, relative to `dist/`: `/` is `index`, others keep their path. */
export const outputName = (path: string) => (path === "/" ? "index" : path.slice(1));
