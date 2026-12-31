import { defineTask } from "../../../../../src/tasks/task";

export default defineTask<{ days?: number }>({
  meta: { description: "Echoes its payload and counts keys" },
  async run({ name, payload, storage, config }) {
    await storage.set("tasks:last", name);
    return { name, days: payload.days ?? 0, keys: (await storage.keys()).length, public: config.public };
  },
});
