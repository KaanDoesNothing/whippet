// app/tasks/cleanup.ts: the task "cleanup"
import { defineTask } from "whippet-lang/app";

export default defineTask<{ days?: number }>({
  meta: { description: "Removes old import records" },
  async run({ payload, storage }) {
    const days = payload.days ?? 30;
    const before = Date.now() - days * 86_400_000;
    let removed = 0;
    for (const key of await storage.keys("data:imports")) {
      const at = await storage.get<number>(key);
      if (at !== null && at < before) {
        await storage.remove(key);
        removed += 1;
      }
    }
    return { removed };
  },
});
