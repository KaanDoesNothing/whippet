bun test                          # components and pages, in memory
bunx playwright install chromium  # once per machine
bun test ./test/sign-in.e2e.ts    # in a real browser
