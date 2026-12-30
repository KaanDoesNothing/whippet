# Today, from a checkout of the repository (whippet-lang is not published yet):
git clone https://github.com/KaanDoesNothing/whippet
cd whippet && bun install && cd ..
bun whippet/packages/create-whippet/src/cli.ts my-app --local whippet/packages/whippet
cd my-app
bun run dev
