# whippet-lang is not on npm yet: clone the repository next to your project.
git clone https://github.com/KaanDoesNothing/whippet
cd whippet && bun install && cd ..
mkdir hello && cd hello
bun init --yes    # a package.json first; without one, bun add writes to a parent folder's
bun add elysia ../whippet/packages/whippet
