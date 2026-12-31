// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  scheduledTasks: {
    // Every hour, on the hour.
    "0 * * * *": ["cleanup"],
    // Weekdays at 07:30, server time.
    "30 7 * * mon-fri": ["reports:daily"],
  },
});
