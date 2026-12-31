// app/tasks/reports/daily.ts: the task "reports:daily"
import { defineTask, runTask } from "whippet-lang/app";

export default defineTask({
  meta: { description: "Mails yesterday's numbers" },
  async run({ scheduledTime, config }) {
    // A task can start another one; it throws if that one is already running.
    await runTask("cleanup", { payload: { days: 90 } });
    return { at: scheduledTime?.toISOString() ?? "manual", base: config.public.apiBase };
  },
});
