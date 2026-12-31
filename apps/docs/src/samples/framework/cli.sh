whippet dev                 # serve on http://localhost:3000, rebuild on change, reload open pages
whippet dev --port 8080     # or PORT=8080 whippet dev
whippet check               # compile and type-check every .whip file and the TypeScript around it
whippet fmt --check         # fail when a .whip file is not formatted
whippet build               # bundle everything into dist/
whippet start               # serve dist/ in production mode
whippet make page about     # write app/pages/about.whip from a checked template (whippet make list)
whippet console             # a REPL with the app loaded
whippet down --retry 60     # answer 503 for maintenance; whippet up brings the app back
whippet bench http://localhost:3000/ --max-p99 200ms  # load test a running app; exits 1 above the limit
