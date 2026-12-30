# Whippet is not on npm yet, so the starter runs from a checkout of the repository.
git clone https://github.com/KaanDoesNothing/whippet
cd whippet && bun install && cd ..
bun whippet/packages/create-whippet/src/cli.ts todo --local whippet/packages/whippet --yes
cd todo
bun run dev
