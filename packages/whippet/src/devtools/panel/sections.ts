/**
 * The Emails and Flags tabs of the DevTools panel (decision 0549). Like the rest of the panel, everything is built
 * with DOM calls and `textContent`. Email previews load in a sandboxed `iframe` from the dev server, which answers
 * them with a `sandbox` Content Security Policy, so an email's markup never runs in the page. The Flags tab is the
 * one place the panel changes the app: it sets flag overrides, in development only.
 */

type Child = Node | string | null;

/**
 * The panel's helpers the tabs build with.
 *
 * @example
 * ```ts
 * const ui: SectionUi = { h, table, redraw: render };
 * ```
 */
export interface SectionUi {
  readonly h: (tag: string, attributes?: Readonly<Record<string, string>>, ...children: Child[]) => HTMLElement;
  readonly table: (caption: string, head: readonly string[], rows: readonly (readonly Child[])[]) => HTMLElement;
  /** Draws the tab again, after a choice in it. */
  readonly redraw: () => void;
  /** Reads the state again from the dev server, after a change. */
  readonly refresh: () => void;
}

interface EmailsData {
  readonly configured: boolean;
  readonly outbox: boolean;
  readonly templates: readonly string[];
  readonly sent: readonly {
    readonly id: string;
    readonly at: number;
    readonly to: readonly string[];
    readonly subject: string;
  }[];
}

interface FlagRow {
  readonly name: string;
  readonly description: string;
  readonly default: boolean;
  readonly rollout: number | null;
  readonly allow: readonly string[];
  readonly deny: readonly string[];
  readonly public: boolean;
  readonly override: boolean | null;
  readonly identities: Readonly<Record<string, boolean>>;
}

const BASE = "/__whippet/devtools/";
let preview: { readonly query: string; readonly label: string } | null = null;
let textMode = false;

function section(sections: unknown, name: string): unknown {
  return typeof sections === "object" && sections !== null ? Reflect.get(sections, name) : undefined;
}

function button(ui: SectionUi, label: string, onClick: () => void, pressed?: boolean): HTMLElement {
  const element = ui.h(
    "button",
    { type: "button", class: "link", ...(pressed === undefined ? {} : { "aria-pressed": String(pressed) }) },
    label,
  );
  element.addEventListener("click", onClick);
  return element;
}

/**
 * The Emails tab: templates with a preview from sample props, and the messages kept in the dev outbox.
 *
 * @example
 * ```ts
 * body.replaceChildren(...emailsView(state.sections, ui));
 * ```
 */
export function emailsView(sections: unknown, ui: SectionUi): Child[] {
  // The app process writes this shape; see `registerAppSections` in src/devtools/app-sections.ts.
  const data = section(sections, "emails") as EmailsData | undefined;
  if (data === undefined)
    return [ui.h("p", { class: "muted" }, "Email is not set up: add `email` to whippet.config.ts.")];
  const show = (query: string, label: string) => () => {
    preview = { query, label };
    ui.redraw();
  };
  const out: Child[] = [];
  if (!data.configured)
    out.push(ui.h("p", { class: "muted" }, "No `email` option yet: previews work, sending does not."));
  else if (data.outbox)
    out.push(ui.h("p", { class: "muted" }, "Development keeps sent messages here instead of delivering them."));
  out.push(
    data.templates.length === 0
      ? ui.h("p", { class: "muted" }, "No templates in app/emails.")
      : ui.table(
          "Templates, previewed with props from app/emails/samples.ts",
          ["Template", ""],
          data.templates.map((name) => [
            name,
            button(ui, "Preview", show(`template=${encodeURIComponent(name)}`, name)),
          ]),
        ),
  );
  if (data.sent.length > 0) {
    out.push(
      ui.table(
        "Sent in this session, newest first",
        ["Time", "To", "Subject", ""],
        [...data.sent]
          .reverse()
          .map((entry) => [
            new Date(entry.at).toLocaleTimeString(),
            entry.to.join(", "),
            entry.subject,
            button(ui, "Show", show(`sent=${encodeURIComponent(entry.id)}`, entry.subject)),
          ]),
      ),
    );
  }
  if (preview !== null) {
    const toggle = button(ui, textMode ? "Show HTML" : "Show plain text", () => {
      textMode = !textMode;
      ui.redraw();
    });
    const src = `${BASE}view?view=emails&${preview.query}${textMode ? "&format=text" : ""}`;
    out.push(
      ui.h(
        "section",
        { class: "card" },
        ui.h("h3", {}, `Preview: ${preview.label}`),
        toggle,
        ui.h("iframe", {
          src,
          title: `Preview of ${preview.label}`,
          sandbox: "",
          style: "width: 100%; height: 480px; border: 0; background: #fff",
        }),
      ),
    );
  }
  return out;
}

async function setFlag(ui: SectionUi, name: string, value: boolean | null): Promise<void> {
  const response = await fetch(`${BASE}act`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ section: "flags", action: "set", name, value }),
  });
  if (!response.ok) console.warn(`[whippet devtools] could not set ${name}: ${await response.text()}`);
  ui.refresh();
}

/**
 * The Flags tab: every flag with its rules, and buttons that set or clear an override for everyone.
 *
 * @example
 * ```ts
 * body.replaceChildren(...flagsView(state.sections, ui));
 * ```
 */
export function flagsView(sections: unknown, ui: SectionUi): Child[] {
  // The app process writes this shape; see `registerAppSections` in src/devtools/app-sections.ts.
  const data = section(sections, "flags") as { readonly flags: readonly FlagRow[] } | undefined;
  if (data === undefined || data.flags.length === 0) {
    return [ui.h("p", { class: "muted" }, "No feature flags: add `flags` to whippet.config.ts.")];
  }
  return [
    ui.table(
      "Feature flags; an override applies to everyone until it is cleared",
      ["Flag", "Rules", "Override", ""],
      data.flags.map((flag) => {
        const rules = [
          `default ${String(flag.default)}`,
          flag.rollout === null ? "" : `rollout ${String(flag.rollout)}%`,
          flag.allow.length === 0 ? "" : `allow ${flag.allow.join(", ")}`,
          flag.deny.length === 0 ? "" : `deny ${flag.deny.join(", ")}`,
          flag.public ? "public" : "",
          Object.keys(flag.identities).length === 0
            ? ""
            : `${String(Object.keys(flag.identities).length)} identity overrides`,
        ].filter((rule) => rule !== "");
        const controls = ui.h(
          "span",
          {},
          button(ui, "On", () => void setFlag(ui, flag.name, true), flag.override === true),
          " ",
          button(ui, "Off", () => void setFlag(ui, flag.name, false), flag.override === false),
          " ",
          button(ui, "Clear", () => void setFlag(ui, flag.name, null)),
        );
        const name = flag.description === "" ? flag.name : ui.h("span", { title: flag.description }, flag.name);
        return [name, rules.join("; "), flag.override === null ? "none" : String(flag.override), controls];
      }),
    ),
  ];
}
