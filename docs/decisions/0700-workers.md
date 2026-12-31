# 0700: Workers: `whippet start --workers`

**Status:** accepted, 2026-12-31. Item 1 of [0019](0019-scaling-and-observability.md). No new dependency.

## Decision

`whippet start --workers <n|auto>` (or `WHIPPET_WORKERS=<n|auto>` for `whippet start`, `bun dist/server.js` and the
executable of `whippet build --compile`, which also takes `--workers`) turns the process into a **supervisor**: it
spawns the server bundle (or the executable itself) N times and serves nothing itself. `auto` is one worker per core
(`os.availableParallelism()`).

- **Port sharing.** Each worker listens with Bun's `reusePort`. Bun's docs say it is Linux only (Windows and macOS
  ignore it for load balancing), so N workers run only on Linux. Elsewhere one worker runs and the supervisor says
  so: `whippet start: 4 workers need the port to be shared (SO_REUSEPORT), which Bun supports only on Linux; running
1 worker on win32. It is still restarted when it crashes.`
- **IPC, not signals.** The supervisor and its workers talk over Bun's IPC channel (`serialization: "json"`): a
  worker sends `{ type: "ready", url }` once it listens, or `{ type: "error", message }` when it cannot, and stops
  gracefully (0304) on `{ type: "stop" }`, on SIGTERM, or when the channel closes (the supervisor died). On Windows
  a signal terminates a process without running its handlers (0304), so signals could not stop a worker gracefully
  there. Workers ignore SIGINT: Ctrl+C reaches every process of the terminal's group, and the supervisor stops the
  workers itself.
- **Crashes.** A worker that exits by itself is started again after 500 ms, doubling per crash in a row up to 30 s;
  one that ran 30 s before crashing starts from 500 ms again. A worker that fails before listening during the first
  start stops the whole group with exit code 1, so a broken build or config does not loop.
- **Rolling restart on SIGHUP** (and `restart()` in code): workers are replaced one at a time. Where a new socket can
  join the port (Linux, and Windows, see below), the new worker listens first and the old one then stops
  gracefully, so no connection is refused. Elsewhere (macOS) the old one stops first; the gap is the new worker's
  start time. A replacement that fails to start leaves the running worker in place and ends the restart with a log
  line. A restart picks up a new `dist/` (or a replaced executable), so `whippet build` then `kill -HUP <pid>`
  deploys in place.
- **Shutdown.** SIGTERM or SIGINT stops every worker gracefully in parallel (each within
  `WHIPPET_SHUTDOWN_TIMEOUT`); a worker still running two seconds after that is killed. A second signal exits at
  once with 1.
- **Workers know their place:** `WHIPPET_WORKER_ID` (0 to N-1), `WHIPPET_WORKERS`, `WHIPPET_SUPERVISED=1`. With
  storage whose locks are private to a process (memory), only worker 0 runs the schedule (0704). Worker 0 warns when
  there are several workers and no shared real-time broker (0706).

## What Windows does (measured on the test machine, Bun 1.5.0)

`reusePort: true` on Windows is not simply ignored: it sets the option that lets a second socket bind the same
port. With both sockets allowing it, the first keeps every connection and the second takes over when the first
closes, without a refused connection. With the first socket plain, a second bind fails with `EADDRINUSE`, even when
the second allows sharing. So every worker on Windows listens with `reusePort`, and a rolling restart hands the port
over with no refused request (tested). A program already listening on the port without the option still makes the
first start fail. A program that also sets the option could bind beside a worker; that is how Windows'
`SO_REUSEADDR` works, and it is the one cost of zero-downtime restarts there. There is no load balancing on Windows,
hence one worker.

Windows has no SIGHUP to send to a process, so a rolling restart there is only available from code
(`supervise(...).restart()`), not from the command line.

## Not chosen

- **`node:cluster`:** Bun implements it on top of `reusePort` too (Linux only), and it would make the server code
  depend on `cluster.isPrimary`. Plain processes keep the bundle unaware of the supervisor except for a few
  environment variables.
- **The supervisor accepting connections and passing sockets on:** Bun cannot pass a socket to another process.
- **A proxy in the supervisor** (as `whippet dev` does, 0120): one more hop for every request in production.
