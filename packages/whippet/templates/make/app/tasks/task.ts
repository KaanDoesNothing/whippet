/** The task `__name__`: `whippet task run __name__`, or on a schedule with `scheduledTasks`. */
import { defineTask } from "whippet-lang/app";
import { log } from "whippet-lang/log";

export default defineTask({
  meta: { description: "__title__" },
  run({ name, payload }) {
    log.info("task ran", { task: name, payload });
    return { done: true };
  },
});
