// Tests never touch data/tracker.sqlite: unless a suite names its own file (test/server.ts does), the database lives
// in memory. Listed under [test] in bunfig.toml.
Bun.env.TRACKER_DATABASE_PATH ??= ":memory:";
Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
