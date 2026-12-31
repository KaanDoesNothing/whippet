# 0770: `whippet bench <url>`

**Status:** accepted, 2026-12-31. Item 2 of [0021](0021-loop-wave-three.md), first listed in
[0019](0019-scaling-and-observability.md). No dependency was added.

## Decision

`whippet bench <url>` sends HTTP load to a running app and prints requests per second, latency percentiles, status
codes, failures and bytes per second. It is not `bun run bench` (`bench/run.ts`), which times the compiler and
renderer inside one process; this one measures a server from the outside, as a client would.

```sh
whippet bench http://localhost:3000/ --duration 30s --concurrency 50 --max-p99 200ms --max-errors 0
```

### Flags

| Flag                                               | Default | Meaning                                                    |
| -------------------------------------------------- | ------- | ---------------------------------------------------------- |
| `--duration <time>`                                | `10s`   | How long to measure                                        |
| `--requests <n>`                                   |         | Measure exactly n requests instead (not with `--duration`) |
| `--concurrency <n>`                                | `10`    | Connections, 1 to 1000                                     |
| `--warmup <time>`                                  | `1s`    | Load before measuring, not counted; `0` for none           |
| `--method <name>`                                  | `GET`   | Any token; upper-cased                                     |
| `--header "Name: value"`                           |         | Repeatable                                                 |
| `--body <text>`, `--body-file <path>`              |         | One of them; refused for GET and HEAD                      |
| `--path <path>`, `--paths-file <path>`             |         | Paths or URLs resolved against the URL, taken in turn      |
| `--follow-redirects`                               | off     | Otherwise a 3xx is the response                            |
| `--timeout <time>`                                 | `10s`   | How long one request, body included, may take              |
| `--json`                                           |         | The report as JSON on stdout                               |
| `--max-p50`, `--max-p90`, `--max-p99`, `--max-avg` |         | Latency limits; a unit is required                         |
| `--max-errors <n>`                                 |         | Limit on errors                                            |
| `--min-rps <n>`                                    |         | Lowest acceptable requests per second                      |
| `--yes`                                            |         | Load a server that is not on this machine without asking   |

The names follow [conventions](../conventions.md): `timeout` is how long one try may take, as in config. Times are
`500ms`, `10s`, `2m`, `1h` or a bare number of seconds, as durations are everywhere (0622), plus `ms` and decimals,
because a load test needs both. The latency limits refuse a bare number: `--max-p99 200` would be 200 seconds,
which is never what someone means.

`--body @file`, as curl writes it, was not used: a body that starts with `@` would be ambiguous. `--path` resolves
against the URL, so `whippet bench http://localhost:3000 --path / --path /about` loads both pages in turn; a line of
`--paths-file` may be a whole URL, and blank lines and `#` comments are skipped.

### Errors and exit codes

An error is a request without a response (a timeout, a refused or closed connection, an unknown host) or a
response with a 4xx or 5xx status: benchmarking a page that answers 404 is a mistake to catch, and `--max-errors 0`
catches it. Statuses and failure kinds are listed separately, so the table says which.

Exit codes follow [0624](0624-cli-output-and-exit-codes.md): `0` when every threshold passed, `1` when one failed or
no request got any response (nothing was measured), `2` for a usage error. Each failed threshold is one line on
stderr, `whippet bench: p99 20.7 ms is above --max-p99 2.00 ms.`, also with `--json`, so a CI log says why. The
table is a listing and stays bare; the first line and the summary start with `whippet bench:`. Progress is drawn in
place on stderr once a second only when stderr is a terminal and the output is not JSON.

### Safety

- Only `http:` and `https:` URLs are accepted, for the URL and every path.
- A target that is not this machine (`localhost`, `*.localhost`, `127.0.0.0/8`, `::1`, `0.0.0.0`) prints
  `whippet bench: <host> is not this machine: load only servers you run or may test.` Without `--yes` the command
  asks when stdin and stdout are a terminal, and exits with 2 otherwise
  (`whippet bench: add --yes to load <host> from a script.`), so a CI job cannot load someone else's server by a
  typo. A private address (`10.x`, `192.168.x`) is another machine and is treated the same way.
- Nothing is retried: a failed request is counted and the connection sends its next one.
- `--concurrency` stops at 1000, a guard against a typo such as `--concurrency 10000`.

How the numbers are measured is [0771](0771-bench-measurement.md).
