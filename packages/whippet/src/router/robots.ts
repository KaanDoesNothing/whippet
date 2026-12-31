/**
 * `robots.txt` (decision 0468): generated from `site.robots`, with a `Sitemap:` line when the site has one. Outside
 * production it tells every crawler to stay away and the plugin adds `X-Robots-Tag: noindex`, so a preview or
 * staging server is not indexed by accident. A `public/robots.txt` of the project's own always wins, because
 * public files are answered before routes.
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { checkSiteUrl, siteUrl, type SiteOptions } from "./site";

/**
 * One group of `robots.txt`: the crawlers it is for and the paths they may or may not fetch.
 *
 * @example
 * ```ts
 * const rule: RobotsRule = { userAgent: "*", disallow: ["/admin", "/api/"] };
 * ```
 */
export interface RobotsRule {
  /** `"*"` for every crawler, or names such as `"GPTBot"`. */
  readonly userAgent: string | readonly string[];
  readonly allow?: readonly string[];
  readonly disallow?: readonly string[];
}

/**
 * The `site.robots` option: `true` lets every crawler fetch everything.
 *
 * @example
 * ```ts
 * const robots: RobotsOptions = { rules: [{ userAgent: "*", disallow: ["/admin"] }], sitemap: true };
 * ```
 */
export type RobotsOptions =
  | boolean
  | {
      /** Default: one group for `*` that allows everything. */
      readonly rules?: readonly RobotsRule[];
      /** Adds `Sitemap: <site.url>/sitemap.xml`. Default `true` while the sitemap is on. */
      readonly sitemap?: boolean;
      /**
       * Whether crawlers may index the site. Default: in production only (`NODE_ENV=production`). When `false`,
       * `robots.txt` disallows everything and every response carries `X-Robots-Tag: noindex, nofollow`.
       */
      readonly indexable?: boolean;
    };

/**
 * The resolved option.
 *
 * @example
 * ```ts
 * const config: RobotsConfig = { text: "User-agent: *\nAllow: /\n", indexable: true };
 * ```
 */
export interface RobotsConfig {
  readonly text: string;
  readonly indexable: boolean;
}

/** Text with a line break or another control character, which could start a line of its own. */
const UNSAFE = {
  test(text: string): boolean {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 0x20 || code === 0x7f) return true;
    }
    return false;
  },
};

function fail(where: string, problem: string, fix: string): never {
  throw new TypeError(`whippet: site.robots.${where}: ${problem}. ${fix}.`);
}

/** A path rule: starts with `/` or `*`, on one line. */
function checkPath(value: unknown, where: string): string {
  if (typeof value !== "string" || UNSAFE.test(value) || !/^[/*]/.test(value)) {
    fail(where, `${JSON.stringify(value)} is not a path`, 'Write a path that starts with "/", such as "/admin"');
  }
  return value;
}

/**
 * Checks `site.robots` and writes the file's text, or returns `null` without the option. Throws a `TypeError` naming
 * the rule for a value that could add lines of its own.
 *
 * @example
 * ```ts
 * robotsConfig({ url: "https://example.com", robots: true }, true)?.text;
 * // "User-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap.xml\n"
 * ```
 */
export function robotsConfig(site: SiteOptions | undefined, production: boolean): RobotsConfig | null {
  const option = site?.robots;
  if (site === undefined || option === undefined || option === false) return null;
  const given = option === true ? {} : option;
  const indexable = given.indexable ?? production;
  if (!indexable) return { text: "User-agent: *\nDisallow: /\n", indexable };
  const rules = given.rules ?? [{ userAgent: "*", allow: ["/"] }];
  const groups = rules.map((rule, index) => {
    const where = `rules[${String(index)}]`;
    const agents = typeof rule.userAgent === "string" ? [rule.userAgent] : rule.userAgent;
    if (
      agents.length === 0 ||
      agents.some((agent) => typeof agent !== "string" || agent === "" || UNSAFE.test(agent))
    ) {
      fail(`${where}.userAgent`, "must name crawlers on one line", 'Write "*" or a name such as "GPTBot"');
    }
    const lines = agents.map((agent) => `User-agent: ${agent}`);
    for (const [i, path] of (rule.allow ?? []).entries())
      lines.push(`Allow: ${checkPath(path, `${where}.allow[${String(i)}]`)}`);
    for (const [i, path] of (rule.disallow ?? []).entries()) {
      lines.push(`Disallow: ${checkPath(path, `${where}.disallow[${String(i)}]`)}`);
    }
    // A group without rules allows everything, which an empty `Disallow:` says explicitly.
    if (lines.length === agents.length) lines.push("Disallow:");
    return lines.join("\n");
  });
  const sitemap = given.sitemap ?? site.sitemap !== false;
  const footer = sitemap ? `\n\nSitemap: ${siteUrl(checkSiteUrl(site.url), "/sitemap.xml")}` : "";
  return { text: `${groups.join("\n\n")}${footer}\n`, indexable };
}

/**
 * The `/robots.txt` response.
 *
 * @example
 * ```ts
 * app.get("/robots.txt", () => robotsResponse(config));
 * ```
 */
export function robotsResponse(config: RobotsConfig): Response {
  return new Response(config.text, { headers: { "content-type": "text/plain; charset=utf-8" } });
}

/**
 * Writes `robots.txt` into a static build's `public/` folder (decision 0468), as production sees it, unless the
 * project ships its own. Returns the file written, or `null`.
 *
 * @example
 * ```ts
 * await writeRobots(config, join(root, "public"));
 * ```
 */
export async function writeRobots(config: unknown, dir: string): Promise<string | null> {
  const site: unknown = typeof config === "object" && config !== null ? Reflect.get(config, "site") : undefined;
  if (typeof site !== "object" || site === null || typeof Reflect.get(site, "url") !== "string") return null;
  // `url` was checked to be a string; `robotsConfig` validates the rest.
  const robots = robotsConfig(site as SiteOptions, true);
  const file = join(dir, "robots.txt");
  if (robots === null || existsSync(file)) return null;
  await mkdir(dir, { recursive: true });
  await writeFile(file, robots.text);
  return file;
}
