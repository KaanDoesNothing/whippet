# 0805: `whippet bench --rate`: an open loop

**Status:** accepted, 2026-12-31. Item 3 of [0022](0022-loop-wave-four.md), closing the first gap of
[0772](0772-bench-tests-and-gaps.md). No dependency was added.

## Decision

`--rate <n>` sends n requests per second in total, on a fixed schedule: request i is due at `start + i / rate`,
whatever happened to the requests before it. The closed loop of [0771](0771-bench-measurement.md) stays the default
and is unchanged.

```sh
whippet bench http://localhost:3000/ --rate 500/s --duration 30s --concurrency 50 --max-p99 100ms
```

- **The value** is `500`, `500/s` or `30/m`: a bare number is per second, and a unit is allowed because a rate is a
  number per time, as a duration is a number with a unit (0622). Above 0 and up to 100,000 per second, a guard
  against typos as `--concurrency` stops at 1000. `/h` is refused: a load test that slow is a cron job.
- **Latency runs from when the request was due**, not from when it was sent. This corrects coordinated omission: a
  request that waited because the server stalled or every connection was busy counts the wait, as a user arriving
  then would have. A second histogram, **service time**, runs from the actual send, so the report shows both: close
  together, the server kept up; far apart, requests queued in the client.
- **`--concurrency` is the most requests in flight.** When that many are in flight, the request that is due waits
  for one to finish and is counted **late**. It is never skipped: late requests go out as soon as a connection is
  free, catching up on the schedule. A request still waiting when `--duration` ends is **not sent**: it is counted
  as a failure of kind `not sent`, and so as an error that `--max-errors 0` catches, and its time is in neither
  histogram (it has no end). With `--requests` every request is sent, however late.
- **Achieved rate** is requests sent per second, from the first due time to the last send plus one interval, so a
  run that kept the schedule reads exactly the target. The table has a `Rate` row (target, sent per second, late,
  not sent) and a `Service` row; the summary line adds `(target 500/s)`. Late and not-sent requests each print one
  line on stderr, which does not fail the run: a missed rate is what `--min-rps` is for.
- **Thresholds** (`--max-p50` and the others) apply to the corrected latency. `--min-rps` still compares responses
  per second.
- **JSON** gains `rate` (`{ target, achieved, late, notSent }`), `serviceTime` (the shape of `latency`), and
  `coordinatedOmissionCorrected: true`. In the closed loop `rate` and `serviceTime` are `null` and the flag is
  `false`, so the keys are the same in both modes.
- **Warm-up** runs on the same schedule, uncounted, and the measured schedule starts once its requests have finished.
- **Timing.** On Bun 1.5.0 on Windows, `Bun.sleep(2)` returned after 2.06 to 2.68 ms. Waiting that way added about
  0.5 ms to every corrected latency (the first real run read an average of 968 µs against a service time of
  491 µs). The scheduler now sleeps until a millisecond before the due time and yields to the event loop with
  `setImmediate` for the rest, which costs some CPU and brings the two within about 10 µs (322 µs against 314 µs at
  3,000/s). A request due before the end whose timer woke just after it is still sent; only one still waiting for a
  connection is not.

## Rejected

- **Dropping late requests** (sending only those whose time slot is free): the rate looks kept, and the requests
  that would have shown the stall vanish, which is the omission this mode exists to correct.
- **An unbounded number in flight:** a stalled server would get thousands of connections from one process, and
  Bun's pool keeps 64 alive (0771). The limit is the flag people already set, and late requests say when it bit.
- **Counting the time of unsent requests** up to the end of the run as their latency: a made-up number for a
  request that never had a response. They are errors instead.
- **Per-request timers** (`setTimeout` for each due time): thousands of timers at high rates, the same lateness, and
  no single place to count late requests.
