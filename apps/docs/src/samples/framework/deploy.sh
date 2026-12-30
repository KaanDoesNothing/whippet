# On the build machine or in CI
bun install --frozen-lockfile
whippet check
whippet build

# On the server: Bun and the dist/ folder. Dependencies are bundled into dist/server.js.
export WHIPPET_SECRET="$(cat /run/secrets/whippet)"   # at least 32 random bytes; the same on every instance
export PORT=3000 HOST=0.0.0.0
bun dist/server.js       # or: whippet start, where whippet-lang is installed
