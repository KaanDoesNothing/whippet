// The task "cleanup": resets the counters. Run it with `whippet task run cleanup`.
import { defineTask } from "whippet-lang/app";

export default defineTask({
  meta: { description: "Resets the visit and quote counters" },
  async run({ storage }) {
    const keys = ["visits", "quotes-served"];
    for (const key of keys) await storage.remove(key);
    return { removed: keys };
  },
});
