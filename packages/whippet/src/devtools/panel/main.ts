/**
 * The DevTools panel in the browser (decision 0440). `whippet dev`'s reload script imports it on every page; it
 * adds a button in the corner that opens a panel (also Shift+Alt+D) with the page's route, its component tree, its
 * live components and actions, client state, the routes, recent requests and build problems.
 *
 * Everything is built with DOM calls and `textContent`, never from HTML strings, so data from the app cannot
 * inject markup. The panel lives in a shadow root with its own linked stylesheet, so it works under a strict
 * Content Security Policy and the page's styles do not reach it. It only reads: nothing here changes the app's
 * state, except the Flags tab, which sets flag overrides (decision 0549). Never served in production: only the dev
 * server answers its URL.
 */
import type { LoggedRequest } from "../server";
import type { Trace, TraceComponent, TraceRoutes } from "../trace";
import type { WaterfallRow } from "../../telemetry/waterfall";
import { dataView, queryProblemCards, queryProblemCount } from "./data";
import { jobsView } from "./jobs";
import { emailsView, flagsView, type SectionUi } from "./sections";

interface PanelState {
  readonly root: string;
  readonly problems: readonly { readonly title: string; readonly text: string }[];
  readonly requests: readonly LoggedRequest[];
  readonly trace: Trace | null;
  readonly routes: TraceRoutes | null;
  /** Data of the app's extra sections: `emails` and `flags` (decision 0549). */
  readonly sections: unknown;
  /** The page request's spans (decision 0729); absent from an older app process. */
  readonly waterfall?: readonly WaterfallRow[];
}

const BASE = "/__whippet/devtools/";
const TABS = [
  "Page",
  "Components",
  "Live",
  "Client",
  "Routes",
  "Requests",
  "Emails",
  "Flags",
  "Jobs",
  "Data",
  "Problems",
] as const;
type Tab = (typeof TABS)[number];

type Child = Node | string | null;

function h(tag: string, attributes: Readonly<Record<string, string>> = {}, ...children: Child[]): HTMLElement {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  for (const child of children) if (child !== null) element.append(child);
  return element;
}

const json = (value: unknown): HTMLElement => h("pre", {}, JSON.stringify(value, null, 2));

/** The trace id of the page in view: the latest fetch of this URL (smooth navigation), else the document's own. */
function traceId(): string {
  const timings = (entry: PerformanceEntry | undefined): readonly PerformanceServerTiming[] =>
    entry instanceof PerformanceResourceTiming ? entry.serverTiming : [];
  const resources = performance.getEntriesByType("resource").filter((entry) => entry.name === location.href);
  for (const entry of [...resources.reverse(), ...performance.getEntriesByType("navigation")]) {
    const found = timings(entry).find((timing) => timing.name === "trace");
    if (found !== undefined) return found.description;
  }
  return "";
}

async function openFile(file: string): Promise<void> {
  const response = await fetch(`${BASE}open`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ file }),
  });
  if (!response.ok) console.warn(`[whippet devtools] could not open ${file}: ${await response.text()}`);
}

function fileLink(file: string, label = file): HTMLElement {
  const button = h("button", { type: "button", class: "link", title: `Open ${file} in the editor` }, label);
  button.addEventListener("click", () => void openFile(file));
  return button;
}

function definitionList(rows: readonly (readonly [string, Child])[]): HTMLElement {
  return h("dl", {}, ...rows.flatMap(([term, value]) => [h("dt", {}, term), h("dd", {}, value)]));
}

function table(caption: string, head: readonly string[], rows: readonly (readonly Child[])[]): HTMLElement {
  return h(
    "table",
    {},
    h("caption", {}, caption),
    h("thead", {}, h("tr", {}, ...head.map((name) => h("th", { scope: "col" }, name)))),
    h("tbody", {}, ...rows.map((row) => h("tr", {}, ...row.map((cell) => h("td", {}, cell))))),
  );
}

interface DecodedSnapshot {
  readonly c: string;
  readonly i: string;
  readonly b: string;
  readonly p: unknown;
  readonly s: unknown;
  readonly u: string;
  readonly t: number;
  readonly x: number;
}

/** The payload of a snapshot, decoded but not verified: the server verifies it on every action. */
function decodeSnapshot(token: string): DecodedSnapshot | null {
  const payload = token.slice(0, Math.max(0, token.lastIndexOf(".")));
  try {
    const base64 = payload.replaceAll("-", "+").replaceAll("_", "/");
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    // The fields are shown as they are; a wrong shape only shows as missing values.
    return typeof value === "object" && value !== null ? (value as DecodedSnapshot) : null;
  } catch {
    return null;
  }
}

const time = (seconds: number): string => new Date(seconds * 1000).toLocaleTimeString();

function pageView(state: PanelState): Child[] {
  const trace = state.trace;
  if (trace === null) {
    return [h("p", { class: "muted" }, "No trace for this page: it was not rendered from a page file, or it is old.")];
  }
  const timings = [
    ["Loads", `${String(trace.loads.reduce((sum, load) => sum + load.ms, 0))} ms`],
    ["Render", `${String(trace.renderMs)} ms`],
    ["Total", `${String(trace.totalMs)} ms`],
  ] as const;
  return [
    h("h3", {}, "Route"),
    definitionList([
      ["URL", `${trace.method} ${trace.url}`],
      ["Route", trace.route],
      ["File", fileLink(trace.file)],
      ["Layouts", trace.layouts.length === 0 ? "none" : h("span", {}, ...trace.layouts.map((file) => fileLink(file)))],
    ]),
    h("h3", {}, "Params"),
    json(trace.params),
    h("h3", {}, "Query"),
    json(trace.query),
    h("h3", {}, "Timings"),
    definitionList(timings),
    h("h3", {}, "Trace"),
    waterfallView(state.waterfall ?? []),
    h("h3", {}, "Loads"),
    ...(trace.loads.length === 0
      ? [h("p", { class: "muted" }, "No @route section loaded anything.")]
      : trace.loads.map((load) =>
          h("section", { class: "card" }, h("p", {}, fileLink(load.file), ` ${String(load.ms)} ms`), json(load.data)),
        )),
  ];
}

/**
 * The request's spans as a table: name indented by depth, start and duration, and a bar placed on the request's
 * time line. The bar is decoration (the numbers are in the cells), sized through the CSSOM, which a strict
 * `style-src` allows.
 */
function waterfallView(rows: readonly WaterfallRow[]): HTMLElement {
  if (rows.length === 0) return h("p", { class: "muted" }, "No spans for this page.");
  const total = Math.max(...rows.map((row) => row.start + row.ms), 0.01);
  return table(
    "Spans of this request",
    ["Span", "Start", "Duration", "Timeline"],
    rows.map((row) => {
      const name = h("span", { class: row.error ? "bad" : "" }, row.name);
      name.style.paddingLeft = `${String(row.depth)}rem`;
      const bar = h("span", { class: row.error ? "bar bad-bar" : "bar", "aria-hidden": "true" });
      bar.style.marginLeft = `${String((row.start / total) * 100)}%`;
      bar.style.width = `${String(Math.max((row.ms / total) * 100, 0.5))}%`;
      const label = Object.entries(row.attributes)
        .map(([key, value]) => `${key}=${String(value)}`)
        .join("\n");
      if (label !== "") name.title = label;
      return [name, `${String(row.start)} ms`, `${String(row.ms)} ms`, h("span", { class: "track" }, bar)];
    }),
  );
}

function tree(nodes: readonly TraceComponent[], top: boolean): HTMLElement {
  return h(
    "ul",
    { class: top ? "tree top" : "tree" },
    ...nodes.map((node) =>
      h(
        "li",
        {},
        fileLink(node.id, node.name),
        " ",
        h("span", { class: "muted" }, `${node.id} · ${String(node.ms)} ms`),
        node.live ? h("span", { class: "live" }, " live") : null,
        node.children.length > 0 ? tree(node.children, false) : null,
      ),
    ),
  );
}

function componentsView(state: PanelState): Child[] {
  const components = state.trace?.components ?? [];
  if (components.length === 0) return [h("p", { class: "muted" }, "No components were recorded for this page.")];
  return [h("p", { class: "muted" }, "As rendered on the server, outermost first."), tree(components, true)];
}

function liveView(state: PanelState): Child[] {
  const roots = [...document.querySelectorAll("[data-whippet]")];
  const now = Date.now() / 1000;
  const cards = roots.map((root) => {
    const rendered = decodeSnapshot(root.getAttribute("data-whippet") ?? "");
    // The snapshot of the instance's last action is newer than the one the page was rendered with.
    const latest = state.requests.findLast((request) => request.action?.instance === rendered?.i && request.snapshot);
    const snapshot = latest?.snapshot === undefined ? rendered : decodeSnapshot(latest.snapshot);
    if (snapshot === null) return h("p", { class: "bad" }, "A live component with an unreadable snapshot.");
    const left = Math.round(snapshot.x - now);
    return h(
      "section",
      { class: "card" },
      h("p", {}, fileLink(snapshot.c, snapshot.c)),
      definitionList([
        ["Instance", snapshot.i],
        ["Identity", snapshot.u === "" ? "anonymous" : snapshot.u],
        ["Issued", time(snapshot.t)],
        ["Expires", left > 0 ? `${time(snapshot.x)} (in ${String(left)} s)` : h("span", { class: "bad" }, "expired")],
        ["Build", snapshot.b],
      ]),
      h("h3", {}, "State"),
      json(snapshot.s),
      h("h3", {}, "Props"),
      json(snapshot.p),
    );
  });
  const actions = state.requests.filter((request) => request.action !== undefined).reverse();
  return [
    ...(cards.length === 0 ? [h("p", { class: "muted" }, "No live components on this page.")] : cards),
    actions.length === 0
      ? h("p", { class: "muted" }, "No actions yet.")
      : table(
          "Action log, newest first",
          ["Component", "Action", "Status", "Time"],
          actions.map((request) => [
            request.action?.component ?? "",
            request.action?.name ?? "",
            h("span", request.status < 400 ? {} : { class: "bad" }, String(request.status)),
            `${String(request.ms)} ms`,
          ]),
        ),
  ];
}

function storedStores(): [string, unknown][] {
  const found: [string, unknown][] = [];
  for (const [label, storage] of [
    ["session", () => sessionStorage],
    ["local", () => localStorage],
  ] as const) {
    try {
      const area = storage();
      for (let i = 0; i < area.length; i++) {
        const key = area.key(i);
        if (key?.startsWith("whippet:store:") !== true) continue;
        found.push([`${key.slice("whippet:store:".length)} (${label})`, JSON.parse(area.getItem(key) ?? "null")]);
      }
    } catch {
      // Storage switched off, or a value that is not JSON: nothing to show.
    }
  }
  return found;
}

function clientView(): Child[] {
  const roots = [...document.querySelectorAll("[data-w-client]")];
  const stores = storedStores();
  const parse = (text: string | null): unknown => {
    try {
      return JSON.parse(text ?? "{}");
    } catch {
      return text;
    }
  };
  return [
    h("p", { class: "muted" }, "Read only. Client roots show the state the server rendered them with."),
    ...(roots.length === 0
      ? [h("p", { class: "muted" }, "No client components on this page.")]
      : roots.map((root) => {
          const id = root.getAttribute("data-w-client") ?? "";
          return h(
            "section",
            { class: "card" },
            h("p", {}, fileLink(id, id)),
            json(parse(root.getAttribute("data-w-state"))),
          );
        })),
    h("h3", {}, "Persisted stores"),
    ...(stores.length === 0
      ? [h("p", { class: "muted" }, "No persisted stores.")]
      : stores.map(([name, value]) => h("section", { class: "card" }, h("p", {}, name), json(value)))),
  ];
}

function routesView(state: PanelState): Child[] {
  const routes = state.routes;
  if (routes === null) return [h("p", { class: "muted" }, "The app is not running.")];
  return [
    table(
      "Pages",
      ["Path", "File"],
      routes.pages.map((page) => [page.path, fileLink(page.file)]),
    ),
    table(
      "Server routes",
      ["Path", "File"],
      routes.api.map((route) => [route.path, fileLink(route.file)]),
    ),
    table(
      "Middleware",
      ["File"],
      routes.middleware.map((file) => [fileLink(file)]),
    ),
  ];
}

function requestsView(state: PanelState): Child[] {
  if (state.requests.length === 0) return [h("p", { class: "muted" }, "No requests yet.")];
  return [
    table(
      "Recent requests, newest first",
      ["Request", "Status", "Time", "Server-Timing"],
      [...state.requests]
        .reverse()
        .map((request) => [
          `${request.method} ${request.path}`,
          h("span", request.status < 400 ? {} : { class: "bad" }, String(request.status)),
          `${String(request.ms)} ms`,
          request.timing.replace(/,?\s*trace;desc="[^"]*"/, ""),
        ]),
    ),
  ];
}

function problemsView(state: PanelState): Child[] {
  const build =
    state.problems.length === 0
      ? [h("p", {}, "No build problems.")]
      : state.problems.map((problem) =>
          h("section", { class: "card" }, h("h3", {}, problem.title), h("pre", {}, problem.text)),
        );
  // N+1 queries of recent requests (decision 0751), also in the Data tab.
  return queryProblemCount(state.sections) === 0 ? build : [...build, ...queryProblemCards(state.sections, sectionUi)];
}

function view(tab: Tab, state: PanelState): Child[] {
  switch (tab) {
    case "Page":
      return pageView(state);
    case "Components":
      return componentsView(state);
    case "Live":
      return liveView(state);
    case "Client":
      return clientView();
    case "Routes":
      return routesView(state);
    case "Requests":
      return requestsView(state);
    case "Emails":
      return emailsView(state.sections, sectionUi);
    case "Flags":
      return flagsView(state.sections, sectionUi);
    case "Jobs":
      return jobsView(state.sections, sectionUi);
    case "Data":
      return dataView(state.sections, sectionUi);
    case "Problems":
      return problemsView(state);
  }
}

// Set by `mount`, which owns drawing and refreshing; the Emails and Flags tabs call back into it.
const hooks = { redraw: (): void => undefined, refresh: (): void => undefined };
const sectionUi: SectionUi = {
  h,
  table,
  redraw: () => {
    hooks.redraw();
  },
  refresh: () => {
    hooks.refresh();
  },
};

const EMPTY: PanelState = { root: "", problems: [], requests: [], trace: null, routes: null, sections: null };

function mount(): void {
  const host = document.createElement("div");
  host.setAttribute("data-whippet-devtools", "");
  const shadow = host.attachShadow({ mode: "open" });
  const root = h("div", { class: "root" });
  const link = h("link", { rel: "stylesheet", href: `${BASE}panel.css` });
  const toggle = h(
    "button",
    {
      type: "button",
      class: "toggle",
      "aria-expanded": "false",
      "aria-controls": "whippet-devtools-panel",
      "aria-keyshortcuts": "Shift+Alt+D",
      title: "Whippet DevTools (Shift+Alt+D)",
    },
    "Whippet DevTools",
  );
  const close = h("button", { type: "button", class: "close" }, "Close");
  const tablist = h("div", { role: "tablist", "aria-label": "DevTools sections" });
  const body = h("div", { role: "tabpanel", tabindex: "0", id: "whippet-devtools-body" });
  const panel = h(
    "aside",
    { id: "whippet-devtools-panel", class: "panel", "aria-label": "Whippet DevTools", hidden: "" },
    h("header", {}, h("h2", {}, "Whippet DevTools"), close),
    tablist,
    body,
  );
  root.append(toggle, panel);
  shadow.append(link, root);

  let state = EMPTY;
  const isOpen = (): boolean => !panel.hasAttribute("hidden");
  let tab: Tab = "Page";
  const tabs = TABS.map((name) => {
    const button = h(
      "button",
      { type: "button", role: "tab", id: `whippet-devtools-tab-${name}`, "aria-controls": "whippet-devtools-body" },
      name,
    );
    button.addEventListener("click", () => {
      select(name, false);
    });
    return button;
  });
  tablist.append(...tabs);

  const render = (): void => {
    for (const [index, button] of tabs.entries()) {
      const selected = TABS[index] === tab;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    body.setAttribute("aria-labelledby", `whippet-devtools-tab-${tab}`);
    body.replaceChildren(...view(tab, state).filter((child) => child !== null));
  };
  let shown = "";
  const refresh = async (): Promise<void> => {
    let text = shown;
    try {
      const response = await fetch(`${BASE}state?trace=${encodeURIComponent(traceId())}`);
      if (response.ok) text = await response.text();
    } catch {
      // The dev server is restarting; the reload script reloads the page when it is back.
    }
    // Unchanged data is not drawn again, so focus and scroll inside the panel stay where they are.
    if (text === shown || !isOpen()) return;
    shown = text;
    // The dev server writes this shape; see `createDevtools` in src/devtools/server.ts.
    state = { ...EMPTY, ...(JSON.parse(text) as Partial<PanelState>) };
    const focusable = [...body.querySelectorAll("button")];
    const active = shadow.activeElement;
    const focused = focusable.findIndex((button) => button === active);
    render();
    if (focused !== -1) [...body.querySelectorAll("button")][focused]?.focus();
  };
  hooks.redraw = render;
  hooks.refresh = () => void refresh();
  // While open, the panel follows actions and new requests.
  setInterval(() => {
    if (isOpen()) void refresh();
  }, 1000);
  const select = (name: Tab, focus: boolean): void => {
    tab = name;
    render();
    // The Live and Client tabs read the page itself, which may have changed since the last draw.
    shown = "";
    if (focus) tabs[TABS.indexOf(name)]?.focus();
  };
  const setOpen = (open: boolean): void => {
    panel.toggleAttribute("hidden", !open);
    toggle.setAttribute("aria-expanded", String(open));
    if (open) {
      render();
      tabs[TABS.indexOf(tab)]?.focus();
      void refresh();
    } else toggle.focus();
  };

  toggle.addEventListener("click", () => {
    setOpen(!isOpen());
  });
  close.addEventListener("click", () => {
    setOpen(false);
  });
  tablist.addEventListener("keydown", (event) => {
    const index = TABS.indexOf(tab);
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % TABS.length
        : event.key === "ArrowLeft"
          ? (index + TABS.length - 1) % TABS.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? TABS.length - 1
              : null;
    const name = next === null ? undefined : TABS[next];
    if (name === undefined) return;
    event.preventDefault();
    select(name, true);
  });
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setOpen(false);
  });
  window.addEventListener("keydown", (event) => {
    if (event.code === "KeyD" && event.shiftKey && event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      setOpen(!isOpen());
    }
  });
  // Live components change their snapshot after every action; the open panel follows.
  new MutationObserver(() => {
    if (isOpen()) void refresh();
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["data-whippet"] });

  // Outside <body>, so a navigation that replaces the body (decision 0311) keeps the panel.
  document.documentElement.append(host);
}

if (document.querySelector("[data-whippet-devtools]") === null) mount();
