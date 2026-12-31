/**
 * The Jobs tab of the DevTools panel (decision 0579): job counts, the waiting, running and failed jobs, and the
 * events emitted lately. Failed jobs can be retried or deleted, in development only. Built with DOM calls and
 * `textContent` like the rest of the panel.
 */
import type { SectionUi } from "./sections";

type Child = Node | string | null;

interface JobRow {
  readonly id: string;
  readonly name: string;
  readonly queue: string;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly runAt: number;
  readonly error: string | null;
  readonly failedAt: number | null;
}

interface JobsData {
  readonly backend: string;
  readonly counts: { readonly waiting: number; readonly running: number; readonly failed: number };
  readonly waiting: readonly JobRow[];
  readonly running: readonly JobRow[];
  readonly failed: readonly JobRow[];
  readonly events: readonly {
    readonly name: string;
    readonly at: number;
    readonly listeners: number;
    readonly queued: number;
  }[];
}

const BASE = "/__whippet/devtools/";

const time = (ms: number): string => new Date(ms).toLocaleTimeString();

async function act(ui: SectionUi, action: "retry" | "flush", id: string | null): Promise<void> {
  const response = await fetch(`${BASE}act`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ section: "jobs", action, ...(id === null ? {} : { id }) }),
  });
  if (!response.ok) console.warn(`[whippet devtools] could not ${action} jobs: ${await response.text()}`);
  ui.refresh();
}

function button(ui: SectionUi, label: string, onClick: () => void): HTMLElement {
  const element = ui.h("button", { type: "button", class: "link" }, label);
  element.addEventListener("click", onClick);
  return element;
}

/**
 * The Jobs tab.
 *
 * @example
 * ```ts
 * body.replaceChildren(...jobsView(state.sections, ui));
 * ```
 */
export function jobsView(sections: unknown, ui: SectionUi): Child[] {
  const value: unknown = typeof sections === "object" && sections !== null ? Reflect.get(sections, "jobs") : undefined;
  if (typeof value !== "object" || value === null || !("counts" in value)) {
    return [ui.h("p", { class: "muted" }, "No jobs yet: define them in app/jobs and queue them with enqueue().")];
  }
  // The app process writes this shape; see `registerJobsSection` in src/jobs/devtools.ts.
  const data = value as JobsData;
  const { waiting, running, failed } = data.counts;
  const out: Child[] = [
    ui.h(
      "p",
      {},
      `Queue: ${data.backend}. ${String(waiting)} waiting, ${String(running)} running, ${String(failed)} failed.`,
    ),
  ];
  const listed = (caption: string, jobs: readonly JobRow[], when: (job: JobRow) => string): void => {
    if (jobs.length === 0) return;
    out.push(
      ui.table(
        caption,
        ["Job", "Queue", "Attempts", "When", "Last error"],
        jobs.map((job) => [
          job.name,
          job.queue,
          `${String(job.attempts)} / ${String(job.maxAttempts)}`,
          when(job),
          job.error ?? "",
        ]),
      ),
    );
  };
  listed("Running", data.running, (job) => `since ${time(job.runAt)}`);
  listed("Waiting", data.waiting, (job) => time(job.runAt));
  if (data.failed.length > 0) {
    out.push(
      ui.table(
        "Failed",
        ["Job", "Queue", "Failed at", "Error", ""],
        data.failed.map((job) => [
          job.name,
          job.queue,
          job.failedAt === null ? "" : time(job.failedAt),
          job.error ?? "",
          ui.h(
            "span",
            {},
            button(ui, "Retry", () => void act(ui, "retry", job.id)),
            " ",
            button(ui, "Delete", () => void act(ui, "flush", job.id)),
          ),
        ]),
      ),
      ui.h(
        "p",
        {},
        button(ui, "Retry all failed", () => void act(ui, "retry", null)),
        " ",
        button(ui, "Delete all failed", () => void act(ui, "flush", null)),
      ),
    );
  }
  out.push(
    data.events.length === 0
      ? ui.h("p", { class: "muted" }, "No events emitted yet.")
      : ui.table(
          "Recent events",
          ["Event", "At", "Listeners", "Queued"],
          data.events.map((event) => [event.name, time(event.at), String(event.listeners), String(event.queued)]),
        ),
  );
  return out;
}
