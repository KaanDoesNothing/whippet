/**
 * The Data tab of the DevTools panel (decision 0751): the N+1 query patterns found in recent requests, each with
 * the relation to load at once and where the app ran it. The Problems tab lists them too. Built with DOM calls and
 * `textContent` like the rest of the panel.
 */
import type { SectionUi } from "./sections";

type Child = Node | string | null;

interface ProblemRow {
  readonly summary: string;
  readonly statement: string;
  readonly count: number;
  readonly suggestion: string;
  readonly relation: string | null;
  readonly location: string | null;
  readonly request: string | null;
  readonly at: number;
}

interface DataSection {
  readonly threshold: number;
  readonly problems: readonly ProblemRow[];
}

const BASE = "/__whippet/devtools/";

/** The `data` section of the state, or `null` when the app process has none (no data layer loaded yet). */
function dataOf(sections: unknown): DataSection | null {
  const value: unknown = typeof sections === "object" && sections !== null ? Reflect.get(sections, "data") : undefined;
  // The app process writes this shape; see `registerDataSection` in src/data/devtools.ts.
  return typeof value === "object" && value !== null && "problems" in value ? (value as DataSection) : null;
}

/**
 * How many N+1 patterns the app process reported lately.
 *
 * @example
 * ```ts
 * queryProblemCount(state.sections); // 2
 * ```
 */
export function queryProblemCount(sections: unknown): number {
  return dataOf(sections)?.problems.length ?? 0;
}

/**
 * One card per N+1 pattern, for the Data and Problems tabs.
 *
 * @example
 * ```ts
 * body.append(...queryProblemCards(state.sections, ui));
 * ```
 */
export function queryProblemCards(sections: unknown, ui: SectionUi): Child[] {
  return (dataOf(sections)?.problems ?? []).map((problem) =>
    ui.h(
      "section",
      { class: "card" },
      ui.h("h3", {}, `N+1: ${problem.summary} ran ${String(problem.count)} times`),
      ui.h(
        "p",
        {},
        `${problem.request ?? "Outside a request"} at ${new Date(problem.at).toLocaleTimeString()}`,
        problem.location === null ? "" : `, from ${problem.location}`,
        ".",
      ),
      ui.h("p", {}, "Load them at once: ", ui.h("code", {}, problem.suggestion)),
      ui.h("pre", {}, problem.statement),
    ),
  );
}

async function clear(ui: SectionUi): Promise<void> {
  const response = await fetch(`${BASE}act`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ section: "data", action: "clear" }),
  });
  if (!response.ok) console.warn(`[whippet devtools] could not clear the data problems: ${await response.text()}`);
  ui.refresh();
}

/**
 * The Data tab.
 *
 * @example
 * ```ts
 * body.replaceChildren(...dataView(state.sections, ui));
 * ```
 */
export function dataView(sections: unknown, ui: SectionUi): Child[] {
  const data = dataOf(sections);
  if (data === null) return [ui.h("p", { class: "muted" }, "No data layer has run a query yet.")];
  const intro = ui.h(
    "p",
    {},
    `A query shape that runs ${String(data.threshold)} or more times with different values in one request is ` +
      "reported here and in the terminal, with the relation to load at once.",
  );
  if (data.problems.length === 0) return [intro, ui.h("p", { class: "muted" }, "No N+1 queries found.")];
  const button = ui.h("button", { type: "button", class: "link" }, "Clear");
  button.addEventListener("click", () => void clear(ui));
  return [intro, ...queryProblemCards(sections, ui), ui.h("p", {}, button)];
}
