/** The job `__name__`. Queue it with `await enqueue(job, { id })`; `whippet jobs work` runs it. */
import { t } from "elysia";
import { defineJob } from "whippet-lang/jobs";
import { log } from "whippet-lang/log";

export default defineJob({
  name: "__name__",
  schema: t.Object({ id: t.Integer() }),
  retries: 3,
  run({ id }, ctx) {
    log.info("__name__ ran", { id, attempt: ctx.attempt });
  },
});
