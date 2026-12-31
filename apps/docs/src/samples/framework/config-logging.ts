// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  logging: {
    // Records below this level are skipped; a channel can set its own.
    level: "info",
    channels: {
      // Readable lines in development, JSON lines in production.
      console: { driver: "console" },
      file: { driver: "file", path: "logs/app.log", maxSize: "10mb", maxFiles: 5 },
      audit: { driver: "file", path: "logs/audit.log", maxFiles: 30, level: "debug" },
    },
    // `log.info(...)` writes to these; `log.channel("audit")` writes to the audit file only.
    default: ["console", "file"],
    // Field names to hide next to the built-in ones (password, token, cookie, authorization, ...).
    redact: ["ssn"],
  },
});
