/**
 * `renderEmail` (decision 0541): renders a `.whip` component as an email. The component's `@style` CSS (and that of
 * everything it imports) is inlined, the body gets a table-based wrapper that mail clients lay out alike, the head
 * gets the meta tags for mobile and dark mode, a hidden preheader is added, and a plain-text version is made from
 * the HTML.
 */
import type { Component } from "../server/component";
import { decodeForCheck } from "../server/entities";
import { escape } from "../server/escape";
import { collectStyles } from "../server/styles";
import { runtimeConfig } from "../runtime-config";
import { storage } from "../storage/registry";
import { disabledSession } from "../session/handle";
import { appI18n } from "../i18n/app";
import { currentLocale } from "../i18n/context";
import { checkHeaderText } from "./address";
import { attribute, elements, parseHtml, setAttribute, writeHtml, type HtmlElement, type HtmlNode } from "./html";
import { inlineRules, splitCss } from "./inline";
import { htmlToText } from "./text";

/**
 * Options of {@link renderEmail}.
 *
 * @example
 * ```ts
 * const options: RenderEmailOptions = { subject: "Welcome", preheader: "Confirm your address to start." };
 * ```
 */
export interface RenderEmailOptions {
  /** The subject. Defaults to the text of a `title` element in the component, if there is one. */
  readonly subject?: string;
  /** Text shown after the subject in inbox lists. Defaults to a `meta(name="preheader" content=...)` element. */
  readonly preheader?: string;
  /** `ctx` inside the component. Defaults to an empty context with `ctx.config` and `ctx.storage`. */
  readonly context?: Readonly<Record<string, unknown>>;
  /**
   * The locale to render in, one of the `i18n` config's `locales`: `t()`, `locale()` and `whippet-lang/format`
   * use it, outside a request too (a task, a job, a script). Defaults to the current request's locale, if any
   * (decision 0595).
   */
  readonly locale?: string;
  /**
   * The `lang` of the document when the component does not write its own `html` element. Defaults to `locale`,
   * then the current request's locale, then `"en"`.
   */
  readonly lang?: string;
  /** Width of the centred content column in pixels when the component gives no `html` element. Defaults to 600. */
  readonly width?: number;
}

/**
 * A rendered email.
 *
 * @example
 * ```ts
 * const email: RenderedEmail = { html: "<!doctype html>...", text: "Welcome, Ada!", subject: "Welcome" };
 * ```
 */
export interface RenderedEmail {
  /** The whole document, styles inlined. */
  readonly html: string;
  /** The plain-text version. */
  readonly text: string;
  /** From the options or the component's `title` element; `undefined` when neither gives one. */
  readonly subject?: string;
}

const PREHEADER_STYLE =
  "display: none; max-height: 0; max-width: 0; overflow: hidden; mso-hide: all; font-size: 1px; line-height: 1px; " +
  "color: transparent; opacity: 0";
// Zero-width joiners after the preheader keep clients from filling the preview with the start of the body.
const PREHEADER_FILL = "&#847;&zwnj;&nbsp;".repeat(40);

function element(tag: string, attributes: [string, string | null][], children: HtmlNode[] = []): HtmlElement {
  return { kind: "element", tag, attributes, children };
}

function textContent(nodes: readonly HtmlNode[]): string {
  return nodes
    .map((node) => (node.kind === "text" ? node.text : node.kind === "element" ? textContent(node.children) : ""))
    .join("");
}

/** Removes the first element matching `test` anywhere in `nodes` and returns it. */
function take(nodes: HtmlNode[], test: (element: HtmlElement) => boolean): HtmlElement | null {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (node?.kind !== "element") continue;
    if (test(node)) {
      nodes.splice(i, 1);
      return node;
    }
    const inner = take(node.children, test);
    if (inner !== null) return inner;
  }
  return null;
}

function find(nodes: readonly HtmlNode[], tag: string): HtmlElement | null {
  for (const { element: found } of elements(nodes)) if (found.tag === tag) return found;
  return null;
}

function emailContext(context: Readonly<Record<string, unknown>> | undefined): object {
  // A context like the plugin's, without a request: the fields given, plus session, config and storage hidden from
  // spreading. Emails are rendered in tasks and scripts too, where there is no visitor.
  const target = Object.assign(Object.create(null) as object, context ?? {});
  Object.defineProperty(target, "session", { value: disabledSession("/login"), enumerable: false });
  Object.defineProperty(target, "config", { value: runtimeConfig(), enumerable: false });
  Object.defineProperty(target, "storage", { value: storage(), enumerable: false });
  return target;
}

/** The default document around a component that writes only its content. */
function wrapContent(content: HtmlNode[], lang: string, width: number): HtmlNode[] {
  const cell = element(
    "td",
    [
      ["align", "left"],
      ["style", `padding: 24px`],
    ],
    content,
  );
  const inner = element(
    "table",
    [
      ["role", "presentation"],
      ["width", "100%"],
      ["style", `max-width: ${String(width)}px; margin: 0 auto`],
    ],
    [element("tr", [], [cell])],
  );
  const outer = element(
    "table",
    [
      ["role", "presentation"],
      ["width", "100%"],
    ],
    [element("tr", [], [element("td", [["align", "center"]], [inner])])],
  );
  const body = element(
    "body",
    [["style", "margin: 0; padding: 0; width: 100%; -webkit-text-size-adjust: 100%"]],
    [outer],
  );
  return [
    { kind: "doctype", text: "doctype html" },
    element("html", [["lang", escape(lang)]], [element("head", []), body]),
  ];
}

/** Meta tags every email head needs, added when the component's head lacks them. */
function completeHead(head: HtmlElement, subject: string | undefined, css: string): void {
  const has = (name: string): boolean =>
    head.children.some((node) => node.kind === "element" && node.tag === "meta" && attribute(node, "name") === name);
  const added: HtmlNode[] = [];
  if (
    !head.children.some(
      (node) => node.kind === "element" && node.tag === "meta" && attribute(node, "charset") !== undefined,
    )
  ) {
    added.push(element("meta", [["charset", "utf-8"]]));
  }
  if (!has("viewport"))
    added.push(
      element("meta", [
        ["name", "viewport"],
        ["content", "width=device-width, initial-scale=1"],
      ]),
    );
  // Stops Apple Mail from scaling the message.
  if (!has("x-apple-disable-message-reformatting"))
    added.push(element("meta", [["name", "x-apple-disable-message-reformatting"]]));
  // Tells clients the email has its own dark styles (from a `prefers-color-scheme` media query), so they do not
  // invert its colors.
  if (!has("color-scheme"))
    added.push(
      element("meta", [
        ["name", "color-scheme"],
        ["content", "light dark"],
      ]),
    );
  if (!has("supported-color-schemes"))
    added.push(
      element("meta", [
        ["name", "supported-color-schemes"],
        ["content", "light dark"],
      ]),
    );
  if (subject !== undefined) added.push(element("title", [], [{ kind: "text", text: escape(subject) }]));
  if (css !== "") added.push(element("style", [], [{ kind: "text", text: css.replace(/<\/(style)/gi, "<\\/$1") }]));
  head.children.unshift(...added);
}

/** Attributes the older clients need on tables and images. */
function tableSafe(nodes: readonly HtmlNode[]): void {
  for (const { element: found } of elements(nodes)) {
    if (found.tag === "table") {
      if (attribute(found, "role") === undefined) setAttribute(found, "role", "presentation");
      for (const name of ["cellpadding", "cellspacing", "border"]) {
        if (attribute(found, name) === undefined) setAttribute(found, name, "0");
      }
    } else if (found.tag === "img") {
      if (attribute(found, "border") === undefined) setAttribute(found, "border", "0");
      if (attribute(found, "alt") === undefined) setAttribute(found, "alt", "");
    }
  }
}

/** Removes the scoping attributes of `@style` (`data-w-...`) that no remaining CSS selects. */
function dropScopes(nodes: readonly HtmlNode[], rest: string): void {
  const used = new Set(rest.match(/data-w-[\w-]+/g) ?? []);
  for (const { element: found } of elements(nodes)) {
    found.attributes = found.attributes.filter(([name]) => !name.startsWith("data-w-") || used.has(name));
  }
}

/** Runs `render` in `locale` with the app's catalogs, checking that the app has i18n and that locale. */
async function inLocale(locale: string, render: () => Promise<string>): Promise<string> {
  const i18n = appI18n();
  if (i18n === null) {
    throw new TypeError(
      `whippet: email: renderEmail() got locale "${locale}", but no app with the i18n option has started. ` +
        "Add i18n to the config, or leave out locale.",
    );
  }
  if (!i18n.config.locales.includes(locale)) {
    throw new TypeError(
      `whippet: email: renderEmail() got locale "${locale}", which is not one of the i18n locales ` +
        `(${i18n.config.locales.join(", ")}). Pass one of them.`,
    );
  }
  return i18n.run(locale, render);
}

/**
 * Renders a component as an email: HTML with inlined styles, a plain-text version, and the subject from the
 * options or a `title` element. A component that writes its own `html` element keeps its layout; otherwise its
 * output goes into a centred, table-based column.
 *
 * @example
 * ```ts
 * import { renderEmail } from "whippet-lang/email";
 * import Welcome from "../app/emails/Welcome.whip";
 *
 * const { html, text, subject } = await renderEmail(Welcome, { name: "Ada", link: "https://example.com/c/1" });
 * // In a task, in the recipient's language:
 * await renderEmail(Welcome, { name: "Ada", link }, { locale: user.locale });
 * ```
 */
export async function renderEmail<Props>(
  component: Component<Props>,
  props: Props,
  options: RenderEmailOptions = {},
): Promise<RenderedEmail> {
  if (component.live !== undefined) {
    throw new TypeError(
      `whippet: email: ${component.id} is a live component; emails cannot run actions. Remove its @server section.`,
    );
  }
  const render = () => component.render(props, { context: emailContext(options.context) });
  const markup = options.locale === undefined ? await render() : await inLocale(options.locale, render);
  const lang = options.lang ?? options.locale ?? currentLocale()?.locale ?? "en";
  const css = collectStyles([component])
    .map((style) => style.css)
    .join("\n");
  const { rules, rest } = splitCss(css);
  let tree = parseHtml(markup);
  const title = take(tree, (found) => found.tag === "title");
  const preheaderMeta = take(tree, (found) => found.tag === "meta" && attribute(found, "name") === "preheader");
  const subjectText =
    options.subject ?? (title === null ? undefined : decodeForCheck(textContent(title.children)).trim());
  const subject = subjectText === undefined ? undefined : checkHeaderText("the subject", subjectText);
  if (find(tree, "html") === null) tree = wrapContent(tree, lang, options.width ?? 600);
  const html = find(tree, "html");
  let head = find(tree, "head");
  if (head === null) {
    head = element("head", []);
    html?.children.unshift(head);
  }
  let body = find(tree, "body");
  if (body === null) {
    body = element("body", [], html === null ? [] : html.children.filter((node) => node !== head));
    if (html !== null) html.children.splice(0, html.children.length, head, body);
  }
  inlineRules(tree, rules);
  tableSafe(tree);
  dropScopes(tree, rest);
  completeHead(head, subject, rest);
  // The preheader comes after inlining, so no rule of the email changes how it is hidden.
  const preheaderContent = preheaderMeta === null ? null : (attribute(preheaderMeta, "content") ?? null);
  const preheaderText = options.preheader ?? (preheaderContent === null ? undefined : decodeForCheck(preheaderContent));
  if (preheaderText !== undefined && preheaderText !== "") {
    body.children.unshift(
      element(
        "div",
        [
          ["data-preheader", null],
          ["style", PREHEADER_STYLE],
        ],
        [{ kind: "text", text: escape(preheaderText) + PREHEADER_FILL }],
      ),
    );
  }
  const text = htmlToText(body.children);
  const doctype = tree.some((node) => node.kind === "doctype") ? "" : "<!doctype html>";
  return { html: doctype + writeHtml(tree), text, ...(subject === undefined ? {} : { subject }) };
}
