/**
 * A latency histogram with bounded memory (decision 0771): microseconds in log-linear buckets, as HDR histograms
 * do, so a run of any length keeps about 100 KB and every percentile is within 0.1% of the true value.
 */

/** Values below this are kept exactly, one bucket per microsecond. */
const LINEAR = 2048;
/** Buckets per power of two above {@link LINEAR}: 1024 gives three significant digits. */
const SUB = 1024;
/** The largest value counted, about 71 minutes; longer ones are counted as this. */
const MAX_MICROS = 2 ** 32 - 1;
const BUCKETS = SUB * 23;

function indexOf(micros: number): number {
  const value = Math.min(MAX_MICROS, Math.max(0, Math.round(micros)));
  if (value < LINEAR) return value;
  // Powers of two above 2^11: each holds SUB buckets of width 2^shift.
  const shift = 31 - Math.clz32(value) - 10;
  return SUB * shift + (value >>> shift);
}

function middleOf(index: number): number {
  if (index < LINEAR) return index;
  const shift = Math.floor(index / SUB) - 1;
  const low = (index - SUB * shift) * 2 ** shift;
  return low + (2 ** shift - 1) / 2;
}

/**
 * Latencies in milliseconds: count, exact min, max and mean, and percentiles from the buckets.
 *
 * @example
 * ```ts
 * const histogram = new LatencyHistogram();
 * histogram.record(1.25);
 * histogram.percentile(99); // 1.25
 * ```
 */
export class LatencyHistogram {
  private readonly counts = new Uint32Array(BUCKETS);
  count = 0;
  min = Infinity;
  max = 0;
  private sum = 0;

  /** Counts one latency, in milliseconds. */
  record(milliseconds: number): void {
    const index = indexOf(milliseconds * 1000);
    this.counts[index] = (this.counts[index] ?? 0) + 1;
    this.count += 1;
    this.sum += milliseconds;
    if (milliseconds < this.min) this.min = milliseconds;
    if (milliseconds > this.max) this.max = milliseconds;
  }

  /** The mean in milliseconds, 0 when nothing was recorded. */
  mean(): number {
    return this.count === 0 ? 0 : this.sum / this.count;
  }

  /** The latency below which `percent` of the values fall, in milliseconds; 0 when nothing was recorded. */
  percentile(percent: number): number {
    if (this.count === 0) return 0;
    const rank = Math.max(1, Math.ceil((percent / 100) * this.count));
    let seen = 0;
    let index = -1;
    while (seen < rank && index < BUCKETS - 1) {
      index += 1;
      seen += this.counts[index] ?? 0;
    }
    // The bucket's middle, kept inside what was really seen.
    return Math.min(this.max, Math.max(this.min, middleOf(index) / 1000));
  }
}
