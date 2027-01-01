/**
 * Generated Open Graph images (decisions 0466 and 0467). A page that loads `og` (`load og = { ... }` in `@route`, or
 * `og:` in a Markdown page's frontmatter) and no `image` gets `page.image` set to `<path>/og/<hash>.png`; the hash
 * covers the template's props, so the URL changes when the text does and can be cached for good. The first request
 * for it renders the `og.template` component to SVG and the SVG to PNG; the PNG and the props are kept in storage
 * (`storage("og")`, the app's storage layer), and `whippet build` writes every image it saw while prerendering.
 */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isComponent } from "../server/component";
import { storage } from "../storage/registry";
import type { PageExports, PageInfo } from "../router/page-info";
import { logger } from "../log/index";
import { fontCoverage, glyphWarning, missingGlyphs, svgText } from "./glyphs";
import { OG_HEIGHT, OG_WIDTH, svgToPng } from "./render";

/**
 * The `og` option.
 *
 * @example
 * ```ts
 * defineConfig({ secret, og: { template: "app/og/Default.whip", fonts: ["app/og/Inter-Bold.ttf"] } });
 * ```
 */
export interface OgOptions {
  /**
   * A `.whip` component that renders one `<svg width="1200" height="630">`. It receives the page's `title`,
   * `description` and `path` and every key of its `og` load as props.
   */
  readonly template: string;
  /**
   * TrueType or OpenType files for the image's text, relative to the project root. The renderer has no system
   * fonts, so text needs at least one; the first is the default family, and the others fill in for characters it
   * lacks. A character no font has is logged as a warning (decision 0923).
   */
  readonly fonts: readonly string[];
}

/** What a template is given: plain text, numbers and booleans. */
export type OgProps = Readonly<Record<string, string | number | boolean | null>>;

interface OgService {
  readonly root: string;
  readonly path: string;
  readonly template: string;
  readonly fonts: readonly string[];
}

const SERVICE = Symbol.for("whippet.og");
/** Hashes this process handed out, for `whippet build` to write. */
const seen = new Set<string>();
const MAX_PROPS = 4096;

function service(): OgService | null {
  const found: unknown = Reflect.get(globalThis, SERVICE);
  // Only `configureOg` stores a value under the symbol.
  return typeof found === "object" && found !== null ? (found as OgService) : null;
}

function fail(key: string, problem: string, fix: string): never {
  throw new TypeError(`whippet: og.${key}: ${problem}. ${fix}.`);
}

/**
 * Checks the `og` option and makes it the one pages use, as `content()` uses the last plugin's collections
 * (decision 0163); `undefined` turns generated images off.
 *
 * @example
 * ```ts
 * configureOg({ template: "app/og/Default.whip", fonts: ["app/og/Inter.ttf"] }, { root, path: "/_whippet" });
 * ```
 */
export function configureOg(
  option: OgOptions | undefined,
  context: { readonly root: string; readonly path: string },
): void {
  if (option === undefined) {
    Reflect.deleteProperty(globalThis, SERVICE);
    seen.clear();
    return;
  }
  if (typeof option.template !== "string" || !option.template.endsWith(".whip")) {
    fail("template", "must be a .whip file", 'Write template: "app/og/Default.whip"');
  }
  // Read as `unknown`, so the check does not narrow the list to `any[]`; a plain JavaScript config may pass anything.
  const fonts: unknown = option.fonts;
  if (!Array.isArray(fonts) || fonts.length === 0) {
    fail(
      "fonts",
      "needs at least one font file, because the renderer has no system fonts",
      'Write fonts: ["app/og/Inter-Bold.ttf"]',
    );
  }
  for (const font of option.fonts) {
    if (typeof font !== "string" || !/\.(?:ttf|otf)$/i.test(font)) {
      fail("fonts", `${JSON.stringify(font)} is not a .ttf or .otf file`, "Use TrueType or OpenType files");
    }
  }
  const value: OgService = {
    root: context.root,
    path: context.path,
    template: resolve(context.root, option.template),
    fonts: option.fonts.map((font) => resolve(context.root, font)),
  };
  Reflect.set(globalThis, SERVICE, value);
  // Images handed out under earlier settings belong to another app and its storage.
  seen.clear();
}

/** The `og` value of a page as props, or `null` when the page has none or it is not plain data. */
function ogProps(value: unknown, page: PageInfo): OgProps | null {
  if (value !== true && (typeof value !== "object" || value === null || Array.isArray(value))) return null;
  const props: Record<string, string | number | boolean | null> = {
    title: page.title,
    description: page.description,
    path: page.path,
  };
  if (typeof value === "object") {
    for (const key of Object.keys(value)) {
      const item: unknown = Reflect.get(value, key);
      if (item === null || typeof item === "string" || typeof item === "number" || typeof item === "boolean") {
        props[key] = item;
      }
    }
  }
  return props;
}

const hashOf = (text: string | Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(text).digest("hex").slice(0, 16);

/**
 * `page` with `image` pointing at its generated Open Graph image, when the `og` option is on, the page loads `og`
 * and has no `image` of its own; otherwise `page` itself. Records the props so the image can be rendered later.
 *
 * @example
 * ```ts
 * const page = await withOgImage(pageInfo(exports, data, "/blog/hello", site), data, exports);
 * page.image; // "/_whippet/og/3f9a0c1d2e4b5a6c.png"
 * ```
 */
export async function withOgImage(
  page: PageInfo,
  route: Readonly<Record<string, unknown>> | undefined,
  exports: PageExports,
): Promise<PageInfo> {
  const og = service();
  if (og === null || page.image !== null) return page;
  const props = ogProps(route?.og ?? exports.frontmatter.og, page);
  if (props === null) return page;
  const json = JSON.stringify(props);
  if (json.length > MAX_PROPS) {
    throw new TypeError(
      `The og load of ${page.path} is longer than ${String(MAX_PROPS)} characters. Keep it to a few short texts.`,
    );
  }
  // A hash of what is drawn, never of a path or a time, so the same source gives the same URL on every build and
  // machine, and a changed template or font gives a new one (decision 0467).
  const svg = await svgOf(og, props);
  const hash = hashOf(`${svg}\0${await fontsDigest(og)}`);
  // Said once per image, in `whippet dev` and in the build's prerender pass, which renders every page (0923).
  if (!seen.has(hash)) {
    const missing = missingGlyphs(svgText(svg), await coverages(og));
    if (missing.length > 0) logger().warn(glyphWarning(page.path, missing), { path: page.path });
  }
  seen.add(hash);
  // Kept, so the image can be rendered by another process or after a restart (with a persistent storage driver).
  const store = storage("og");
  if (!(await store.has(`props:${hash}`))) await store.set(`props:${hash}`, json);
  return { ...page, image: `${og.path}/og/${hash}.png` };
}

/** The SVG of the template for `props`. */
async function svgOf(og: OgService, props: OgProps): Promise<string> {
  const module: unknown = await import(pathToFileURL(og.template).href);
  const template: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  if (!isComponent(template)) throw new TypeError(`og.template ${og.template} is not a Whippet component.`);
  const svg = (await template.render(props, { context: {} })).trim();
  if (!svg.startsWith("<svg"))
    throw new TypeError(`og.template must render one <svg> element; it rendered "${svg.slice(0, 40)}".`);
  return svg;
}

const digests = new Map<string, Promise<string>>();

/** A hash of the font files' bytes, in their configured order, read once per process. */
function fontsDigest(og: OgService): Promise<string> {
  const key = og.fonts.join("\0");
  let digest = digests.get(key);
  if (digest === undefined) {
    const reading = Promise.all(og.fonts.map((font) => Bun.file(font).bytes())).then((files) =>
      hashOf(files.map((bytes) => hashOf(bytes)).join("")),
    );
    reading.catch(() => digests.delete(key));
    digests.set(key, reading);
    digest = reading;
  }
  return digest;
}

const covered = new Map<string, Promise<((code: number) => boolean)[]>>();

/** What each font of `og.fonts` can draw, read once per process. */
function coverages(og: OgService): Promise<((code: number) => boolean)[]> {
  const key = og.fonts.join("\0");
  let found = covered.get(key);
  if (found === undefined) {
    found = Promise.all(og.fonts.map(async (font) => fontCoverage(await Bun.file(font).bytes())));
    found.catch(() => covered.delete(key));
    covered.set(key, found);
  }
  return found;
}

async function render(og: OgService, props: OgProps): Promise<Uint8Array<ArrayBuffer>> {
  const fonts = await Promise.all(og.fonts.map((font) => Bun.file(font).bytes()));
  return svgToPng(await svgOf(og, props), fonts, og.root);
}

const rendering = new Map<string, Promise<Uint8Array<ArrayBuffer> | null>>();

async function image(og: OgService, hash: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const store = storage("og");
  const cached = await store.get<string>(`png:${hash}`);
  if (typeof cached === "string") return new Uint8Array(Buffer.from(cached, "base64"));
  const json = await store.get<string>(`props:${hash}`);
  if (typeof json !== "string") return null;
  // Stored by `withOgImage` above from plain values.
  const png = await render(og, JSON.parse(json) as OgProps);
  await store.set(`png:${hash}`, Buffer.from(png).toString("base64"));
  return png;
}

/**
 * Answers `GET <path>/og/<hash>.png` for a hash a page handed out, rendering it on first request (concurrent
 * requests share one render), or returns `null`.
 *
 * @example
 * ```ts
 * app.onRequest(async ({ request }) => (await serveOgImage(request)) ?? undefined);
 * ```
 */
export async function serveOgImage(request: Request): Promise<Response | null> {
  const og = service();
  if (og === null || (request.method !== "GET" && request.method !== "HEAD")) return null;
  const { pathname } = new URL(request.url);
  const prefix = `${og.path}/og/`;
  if (!pathname.startsWith(prefix)) return null;
  const hash = /^([a-f0-9]{16})\.png$/.exec(pathname.slice(prefix.length))?.[1];
  if (hash === undefined) return null;
  let pending = rendering.get(hash);
  if (pending === undefined) {
    pending = image(og, hash);
    rendering.set(hash, pending);
    void pending.finally(() => rendering.delete(hash)).catch(() => undefined);
  }
  const png = await pending;
  if (png === null) return null;
  return new Response(request.method === "HEAD" ? null : png, {
    headers: {
      "content-type": "image/png",
      // The name is a hash of the props, so it never changes.
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}

/**
 * The image URLs pages of this process handed out, for `whippet build` to write after prerendering.
 *
 * @example
 * ```ts
 * ogImageUrls(); // ["/_whippet/og/3f9a0c1d2e4b5a6c.png"]
 * ```
 */
export function ogImageUrls(): string[] {
  const og = service();
  return og === null ? [] : [...seen].map((hash) => `${og.path}/og/${hash}.png`);
}

export { OG_HEIGHT, OG_WIDTH };
