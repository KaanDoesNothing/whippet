# 0344: Baseline re-recorded with the calibrated method, and the evidence

**Status:** accepted, 2026-12-30. Follows [0340](0340-benchmark-sampling.md) to
[0343](0343-benchmark-sizes-stay-exact.md).

## Recording

`bun run bench -- --update` on an AMD Ryzen 7 5800 (8 cores), Windows 11, Bun 1.5.0, 2026-12-30 16:02 UTC. The
machine was **not** quiet: Roblox Studio, a game launcher and several agents were running, about 37% CPU load
before the run. Calibration: 0.575 ms per run (MAD 0.049 ms). Per-sample MAD of the relative times: 6.7% to 17.1%.

Plain medians, old method against new (not the compared quantity, which is now relative; listed so no change is
hidden):

| Result                     | Old baseline | New baseline | Note                                   |
| -------------------------- | -----------: | -----------: | -------------------------------------- |
| compile `AdminLayout.whip` |     0.614 ms |     0.574 ms |                                        |
| compile `Dashboard.whip`   |     0.584 ms |     0.515 ms |                                        |
| compile `Login.whip`       |     0.096 ms |     0.105 ms |                                        |
| compile `Orders.whip`      |     1.048 ms |     1.039 ms |                                        |
| compile `Settings.whip`    |     0.605 ms |     0.591 ms |                                        |
| compile `Users.whip`       |     2.809 ms |     2.610 ms |                                        |
| parse 2,000-line template  |     19.44 ms |     15.19 ms |                                        |
| `escape` plain x1000       |    0.0166 ms |    0.0128 ms | no clock read per call (0340)          |
| `escape` special x1000     |     0.239 ms |     0.194 ms |                                        |
| render `Login.whip`        |  7.47 M op/s | 12.64 M op/s | no clock read per call (0340)          |
| render `Table.whip`        |   8,739 op/s |  11,370 op/s |                                        |
| `GET /blog` identity       |   5,740 op/s |   6,467 op/s |                                        |
| `GET /blog` Brotli         |   4,133 op/s |   4,416 op/s |                                        |
| browser runtime (gzip)     |       26,784 |       29,192 | **+9.0%**, from other work since 12:15 |
| navigation script (gzip)   |        5,279 |        5,279 |                                        |

The browser runtime grew 9.0% between the previous baseline and this one, from work outside the benchmark (it was
under the 10% limit, so the old check passed too). Re-recording accepts it; whoever owns the runtime should know.

## Five checks in a row

`bun run bench:check` five times back to back, unchanged code, other agents working on the same machine. All five
exited 0 and no entry needed a second measurement.

| Run | Machine speed vs baseline (calibration) | Largest entry change |
| --: | --------------------------------------: | -------------------: |
|   1 |                                   0.97x |                +9.3% |
|   2 |                                   1.00x |               +20.8% |
|   3 |                                   1.26x |               +10.5% |
|   4 |                                   1.32x |               +10.2% |
|   5 |                                   1.24x |               +23.4% |

Compared in plain time against the same baseline, as the old method did, runs 3, 4 and 5 had 4, 3 and 1 entries
more than 25% slower, so each of them would have failed.

## Injected slowdowns (scratch copy of `bench/`, not committed)

The scratch `run.ts` wrapped the real functions; nothing else changed.

| Injection                                                  | First measurement | Second measurement | Verdict |
| ---------------------------------------------------------- | ----------------: | -----------------: | ------- |
| `parse` does its work twice (2x)                           |            +86.1% |            +113.9% | fails   |
| `compile` of `Login.whip` (0.1 ms) does its work twice     |           +112.0% |            +109.1% | fails   |
| `compile` of `Users.whip` twice on every other call (1.5x) |            +40.6% |             +34.4% | fails   |

The 2x run happened while the machine was 1.31x slower than at recording; every other entry passed.
