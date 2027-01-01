// A project whose collection decodes dates, for the test that `loadConfig` configures collections (decision 0912).
import { t } from "elysia";

export default {
  secret: "test-only-secret-of-at-least-32-bytes",
  site: { url: "https://notes.example.com/" },
  content: { collections: { notes: { schema: t.Object({ title: t.String(), date: t.Date() }) } } },
};
