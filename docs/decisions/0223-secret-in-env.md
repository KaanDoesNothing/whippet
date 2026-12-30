# 0223: The generated secret lives in `.env`

**Status:** accepted, 2026-12-30. Follows [0114](0114-config-and-create-app.md) ("no secret is ever generated" at
runtime).

Every template's config reads `secret: Bun.env.WHIPPET_SECRET ?? ""`, so the plugin refuses to start without one.
The starter writes **`.env`** with `WHIPPET_SECRET=` and 32 random bytes from `crypto.getRandomValues`, base64
(the format of the docs' `secret.sh`), with file mode `0600` where the OS has modes. Bun loads `.env` from the
working folder for `bun run dev`, `whippet dev`, `build` and `start`, so a new project runs with no setup and the
secret stays the same across restarts, unlike a secret generated at startup, which 0114 rejected because it signs
everyone out on every restart.

Each template's `.gitignore` lists `.env` and `.env.*` (but not `.env.example`), so the secret is never committed,
also with `--git`, whose first commit runs after `.gitignore` exists. `.env.example` documents the variable and the
command to make a new secret, for deployments, which set `WHIPPET_SECRET` in their environment instead.
