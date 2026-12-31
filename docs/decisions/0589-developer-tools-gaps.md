# 0589: Developer tools: gaps

**Status:** accepted, 2026-12-30.

- **Generators** do not edit existing files (0580), so models, seeders, policies and modules need one line added by
  hand; the hint says which. Plurals follow simple English rules. There is no `--dry-run` yet.
- **Policies** are registered when imported; nothing loads `app/policies` at startup (the accounts records do not
  define such a folder), so the generated policy says to import it once.
- **Seeders** go to `app/db/seeders/<model>.ts`; only `app/db/seed.ts` is run by `whippet db seed`, which calls
  them.
- **Console:** a job queued in a console with the in-memory queue is never run elsewhere.
- **Logging:** no time-based rotation or compression; redaction goes by field names and Bearer/Basic credentials
  only; startup failures logged by other modules (jobs loading, fonts) still use `console.error`.
- **Maintenance:** several machines need a shared storage driver at `maintenance`; the gate reads at most once a
  second, so a request may still pass up to a second after `whippet down`.
