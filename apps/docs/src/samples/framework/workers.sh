whippet build
whippet start --workers auto     # one process per core, sharing port 3000 (Linux)

# The same without the CLI, or with the executable of `whippet build --compile`:
WHIPPET_WORKERS=4 bun dist/server.js
./dist/server --workers 4

# Deploy a new build without refusing a connection: workers are replaced one at a time.
whippet build && kill -HUP "$(pgrep -f 'whippet start')"
