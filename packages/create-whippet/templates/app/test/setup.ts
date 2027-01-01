// Tests never touch app.sqlite: the database lives in memory, and the secret is a test one. Listed under [test] in
// bunfig.toml, and imported first by each test, so they also run from a folder without this bunfig.toml.
import "../preload";

Bun.env.DATABASE_PATH ??= ":memory:";
Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
