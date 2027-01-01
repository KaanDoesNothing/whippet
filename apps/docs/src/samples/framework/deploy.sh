# On the build machine or in CI (`bunx whippet ...` runs the same commands without the scripts)
bun install --frozen-lockfile
bun run check    # whippet check
bun run build    # whippet build

# On the server: Bun and the dist/ folder. Dependencies are bundled into dist/server.js.
export WHIPPET_SECRET="$(cat /run/secrets/whippet)"   # at least 32 random bytes; the same on every instance
export PORT=3000 HOST=0.0.0.0
bun dist/server.js       # or: bun run start, where the project and its dependencies are installed
