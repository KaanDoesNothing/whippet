/**
 * Renders a page of the route table: imports the page and its layouts through the `.whip` loader, runs every
 * `@route` section (layouts first, outermost first), then renders the page and wraps it in its layouts
 * (decisions 0110 and 0112).
 */
import { getSchemaValidator, t } from "elysia";
import { applySchemaDefaults } from "elysia/schema";
import { pathToFileURL } from "node:url";
import { traceLoad, traceRender } from "../devtools/trace";
import { sourceFile, traced } from "../telemetry/instrument";
import { notFound, redirect, type Component } from "../index";
import { isComponent, notAComponent } from "../server/component";
import { renderPageOutput, type PageOutput, type PageStyles } from "../server/head";
import { defer } from "../server/defer";
import { isPageRoute, type PageRoute, type RouteInput } from "../server/route";
import type { ResolvedContext } from "../session/types";
import { pageExports, pageInfo, type PageExports, type PageLocale } from "./page-info";
import type { PageEntry } from "./scan";
import { headTags } from "./seo";
import { withOgImage } from "../og/serve";

/** A page or layout module as the loader compiles it. */
interface PageModule {
  readonly component: Component<Readonly<Record<string, unknown>>>;
  readonly route: PageRoute<Readonly<Record<string, unknown>>> | null;
  /** `frontmatter` and `headings` of a `.md` page, for the layouts' `page` prop (decision 0161). */
  readonly exports: PageExports;
}

/** What a request brings to a page. */
export interface PageRequest {
  /** Path parameters as Elysia decoded them; a catch-all is under `*`. */
  readonly params: Readonly<Record<string, string | undefined>>;
  readonly query: Readonly<Record<string, unknown>>;
  readonly context: ResolvedContext;
  /** Fills `@whippetHead` with the page's styles (decision 0152); inline `<style>` when absent. */
  readonly styles?: PageStyles;
  /** The URL path, for the layouts' `page.path`. Defaults to `/`. */
  readonly path?: string;
  /** Props of the page itself: `{ status, message, id }` for `error.whip` (decision 0213). Defaults to `{}`. */
  readonly props?: Readonly<Record<string, unknown>>;
  /** The site's public origin (`site.url`), for `page.url` and the head tags (decision 0214). */
  readonly site?: string | null;
  /** The page's locale and alternates when the config has `i18n` (decision 0294). */
  readonly locale?: PageLocale | null;
  /**
   * Send the shell at once and the content of `@await` blocks as it is ready (decision 0741). Off by default:
   * every `@await` block waits, as prerendering, cached pages and navigation fetches need.
   */
  readonly stream?: boolean;
}

/**
 * A query string that does not match the page's `query` schema. The plugin answers it with `400 Bad Request`;
 * invalid path parameters are a `404` instead, because no such page exists (decision 0110).
 *
 * @example
 * ```ts
 * if (error instanceof InvalidQuery) return htmlResponse(BAD_REQUEST_PAGE, 400);
 * ```
 */
export class InvalidQuery extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = "InvalidQuery";
  }
}

type ObjectSchema = ReturnType<typeof t.Object>;
/** A compiled `t` schema of a `@route` section or a server route (decision 0211). */
export type Validator = ReturnType<typeof getSchemaValidator<ObjectSchema>>;

interface Validators {
  readonly params: Validator | null;
  readonly query: Validator | null;
}

/**
 * Validators per `@route` section, built once. Extra properties are allowed: a layout's schema describes only the
 * parameters it uses, and a query may carry tracking parameters the page ignores.
 */
const validators = new WeakMap<object, Validators>();

/**
 * A coercing validator that allows extra properties, as `@route` and server routes use for `params` and `query`.
 *
 * @example
 * ```ts
 * const params = validator(t.Object({ id: t.Integer() }));
 * ```
 */
export function validator(schema: unknown): Validator | null {
  if (schema === null || schema === undefined) return null;
  // `@route` schemas are written with `t`; Elysia reports anything else when it builds the validator.
  return getSchemaValidator(schema as ObjectSchema, { coerce: true, additionalProperties: true });
}

function validatorsOf(route: PageRoute<unknown>): Validators {
  let found = validators.get(route);
  if (found === undefined) {
    const schemas = route.schemas(t);
    found = { params: validator(schemas.params), query: validator(schemas.query) };
    validators.set(route, found);
  }
  return found;
}

function check(
  check: Validator | null,
  value: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> | null {
  if (check === null) return value;
  const result = check.safeParse(applySchemaDefaults(check, { ...value }));
  // A successful parse of an object schema is an object.
  return result.success ? result.data : null;
}

const MISSING_LOCALE = Symbol.for("whippet.missing-locale");

/**
 * The `NotFound` thrown for a page requested in a language it does not exist in (decision 0922).
 *
 * @example
 * ```ts
 * throw missingLocale();
 * ```
 */
export function missingLocale(): Error {
  return Object.assign(notFound(), { [MISSING_LOCALE]: true });
}

/**
 * Whether a thrown value is {@link missingLocale}'s.
 *
 * @example
 * ```ts
 * isMissingLocale(missingLocale()); // true
 * ```
 */
export function isMissingLocale(value: unknown): boolean {
  return typeof value === "object" && value !== null && MISSING_LOCALE in value;
}

const throwRedirect = (url: string): never => {
  throw redirect(url);
};
const throwNotFound = (): never => {
  throw notFound();
};

/**
 * Validates the request against one `@route` section and runs its loads. Invalid params throw `NotFound`, an
 * invalid query throws {@link InvalidQuery}.
 */
async function runRoute(
  route: PageRoute<Readonly<Record<string, unknown>>>,
  params: Readonly<Record<string, unknown>>,
  request: PageRequest,
): Promise<Readonly<Record<string, unknown>>> {
  const schemas = validatorsOf(route);
  const validParams = check(schemas.params, params);
  if (validParams === null) throw notFound();
  const validQuery = check(schemas.query, request.query);
  if (validQuery === null) throw new InvalidQuery("The query string does not match the page's `query` schema.");
  const input: RouteInput = {
    params: validParams,
    query: validQuery,
    ctx: request.context,
    t,
    redirect: throwRedirect,
    notFound: throwNotFound,
    defer,
  };
  return route.load(input);
}

const cache = new Map<string, Promise<PageModule>>();

async function importPage(file: string): Promise<PageModule> {
  return pageModuleOf(await import(pathToFileURL(file).href), file);
}

/**
 * Supplies a page or layout that is already imported, under the file path its entry names. Built-in pages of
 * the package (the accounts pages, decision 0566) are imported statically, so a build bundles them and nothing
 * is read from disk at run time.
 *
 * @example
 * ```ts
 * providePage(join(import.meta.dir, "pages/SignIn.whip"), import("./pages/SignIn.whip"));
 * ```
 */
export function providePage(file: string, module: object | Promise<object>): void {
  const found = Promise.resolve(module).then((loaded) => pageModuleOf(loaded, file));
  cache.set(file, found);
  // A failed import is retried from disk on the next request, as for other pages.
  found.catch(() => cache.delete(file));
}

function pageModuleOf(module: unknown, file: string): PageModule {
  const component: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  if (!isComponent(component)) throw notAComponent(component, file);
  const route: unknown = Reflect.get(module as object, "route");
  return {
    component,
    route: isPageRoute(route) ? route : null,
    exports: pageExports(module),
  };
}

/**
 * Imports a page or layout once per process; Bun keeps modules for the life of the process anyway, and
 * `whippet dev` restarts the server when a template changes. A failed import is retried on the next request.
 */
function loadPage(file: string): Promise<PageModule> {
  let found = cache.get(file);
  if (found === undefined) {
    found = importPage(file);
    cache.set(file, found);
    found.catch(() => cache.delete(file));
  }
  return found;
}

/**
 * Elysia names a catch-all `*` and leaves it percent-encoded; the page gets it decoded, under the name of its
 * file, as in `[...rest].whip`. A malformed escape cannot name a page.
 */
function namedParams(entry: PageEntry, params: PageRequest["params"]): Readonly<Record<string, unknown>> {
  if (entry.rest === null) return params;
  const { "*": rest, ...named } = params;
  try {
    return { ...named, [entry.rest]: decodeURIComponent(rest ?? "") };
  } catch {
    throw notFound();
  }
}

/**
 * Renders a page with its layouts to HTML. Every `@route` section runs before anything renders, outermost layout
 * first, so a layout can redirect signed-out visitors before the page loads its data.
 *
 * @example
 * ```ts
 * const html = await renderEntry(entry, { params: { id: "42" }, query: {}, context });
 * ```
 */
export async function renderEntry(entry: PageEntry, request: PageRequest): Promise<string> {
  const { body } = await renderEntryOutput(entry, { ...request, stream: false });
  // Without `stream` the page is always text.
  return typeof body === "string" ? body : new Response(body).text();
}

/**
 * Renders a page like {@link renderEntry}, as a stream when `request.stream` is set and the page has `@await`
 * blocks still loading, with the `Link` header for its head (decisions 0741 and 0742).
 *
 * @example
 * ```ts
 * const { body, links } = await renderEntryOutput(entry, { params: {}, query: {}, context, stream: true });
 * ```
 */
export async function renderEntryOutput(entry: PageEntry, request: PageRequest): Promise<PageOutput> {
  const modules = await Promise.all([...entry.layouts, entry.file].map(loadPage));
  const params = namedParams(entry, request.params);
  const data: (Readonly<Record<string, unknown>> | undefined)[] = [];
  const files = [...entry.layouts, entry.file];
  for (const [index, module] of modules.entries()) {
    const { route } = module;
    // Timed for the DevTools panel under `whippet dev` only (decision 0441).
    const file = files[index] ?? entry.file;
    // A span per `@route` section when telemetry is on (decision 0728).
    data.push(
      route === null
        ? undefined
        : await traced("load", { "code.file.path": sourceFile(file) }, () =>
            traceLoad(file, () => runRoute(route, params, request)),
          ),
    );
  }
  // The page is the last module; layouts get what it says about itself as their `page` prop (decision 0161).
  const last = modules.length - 1;
  const own = modules[last];
  const exports = own?.exports ?? pageExports(null);
  // A page that loads `og` gets a generated preview image when the config has `og` (decision 0467).
  const page = await withOgImage(
    pageInfo(exports, data[last], request.path ?? "/", request.site ?? null, request.locale ?? null),
    data[last],
    exports,
  );
  // A page that says which languages it exists in (a `locales` load, or its Markdown variants) is a 404 in the
  // others, so no link or crawl reaches a page in a language it lacks (decision 0922).
  if (page.locale !== null && !page.locales.includes(page.locale)) throw missingLocale();
  const render = async (): Promise<string> => {
    let html = "";
    for (let i = modules.length - 1; i >= 0; i--) {
      const module = modules[i];
      // `i` stays inside `modules`; the check satisfies noUncheckedIndexedAccess.
      if (module === undefined) continue;
      const inner = html;
      const route = data[i];
      const children = i === modules.length - 1 ? null : () => Promise.resolve(inner);
      html = await module.component.render(
        i === last ? (request.props ?? {}) : { page },
        route === undefined ? { children, context: request.context } : { children, context: request.context, route },
      );
    }
    return html;
  };
  const roots = modules.map((module) => module.component);
  // The page's description, canonical link and Open Graph tags go into `@whippetHead` (decision 0214).
  return renderPageOutput(
    roots,
    entry.file,
    request.styles,
    () => traced("render", { "code.file.path": sourceFile(entry.file) }, () => traceRender(render)),
    headTags(page),
    request.stream === true,
    request.context,
  );
}
