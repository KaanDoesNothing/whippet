/**
 * Robust statistics for `bench/run.ts` (decision 0341): medians, median absolute deviation and a confidence interval
 * for a median. Pure functions on arrays of numbers.
 */

/**
 * The median of `values`, `NaN` for none.
 *
 * @example
 * median([3, 1, 2]); // 2
 */
export function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? Number.NaN;
  return ((sorted[middle - 1] ?? Number.NaN) + (sorted[middle] ?? Number.NaN)) / 2;
}

/**
 * Median absolute deviation from the median: a spread that one or two outliers (a GC pause, another process taking
 * the core) do not move, unlike the standard deviation.
 *
 * @example
 * mad([1, 2, 3, 4, 100]); // 1
 */
export function mad(values: readonly number[]): number {
  const middle = median(values);
  return median(values.map((value) => Math.abs(value - middle)));
}

/**
 * z for a two-sided 99% interval. Each side of a comparison gets its own 99% interval, so a result that is merely
 * noisy has well under a 1% chance of being called slower.
 */
const Z_99 = 2.576;

/**
 * Half the width of a 99% confidence interval for the median of `samples` values with the given MAD. For roughly
 * normal samples the standard deviation is 1.4826 × MAD and the standard error of the median is 1.2533 × σ / √n.
 *
 * @example
 * medianHalfWidth(0.1, 31); // about 0.086
 */
export function medianHalfWidth(spread: number, samples: number): number {
  return (Z_99 * 1.2533 * 1.4826 * spread) / Math.sqrt(Math.max(samples, 1));
}

/** A median with its spread and how many samples it came from. */
export interface Summary {
  readonly median: number;
  readonly mad: number;
  readonly samples: number;
}

/**
 * Summarizes samples as median, MAD and count.
 *
 * @example
 * summarize([1, 2, 3]); // { median: 2, mad: 1, samples: 3 }
 */
export function summarize(values: readonly number[]): Summary {
  return { median: median(values), mad: mad(values), samples: values.length };
}

/**
 * Whether `current` is slower than `base` beyond doubt: the lower end of its 99% interval is above the upper end of
 * the baseline's. Both are times (lower is better).
 *
 * @example
 * clearlySlower({ median: 2, mad: 0.1, samples: 31 }, { median: 1, mad: 0.1, samples: 31 }); // true
 */
export function clearlySlower(current: Summary, base: Summary): boolean {
  const low = current.median - medianHalfWidth(current.mad, current.samples);
  const high = base.median + medianHalfWidth(base.mad, base.samples);
  return low > high;
}
