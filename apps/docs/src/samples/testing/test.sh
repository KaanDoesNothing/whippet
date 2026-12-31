bun test                            # components, pages and actions, in memory
bunx playwright install chromium    # once per machine
bun test ./test/counter.e2e.ts      # in a real browser
