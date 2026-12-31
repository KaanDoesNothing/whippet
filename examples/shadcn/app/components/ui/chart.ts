/**
 * The geometry of Chart (decision 0676): scales, bars and lines computed on the server, so the chart is plain SVG
 * that needs no script. Adapted from the shape of shadcn/ui's chart config (MIT licence, see ./LICENSE.md).
 */

/** One series of a chart: the data key it reads, and its name in the legend and the table. */
export interface ChartSeries {
  readonly key: string;
  readonly label: string;
}

/** One row of data: the category under `index`, and a number for each series key. */
export type ChartRow = Readonly<Record<string, string | number>>;

/** Where everything goes, in the units of the SVG's `viewBox`. */
export interface ChartLayout {
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly bottom: number;
  readonly ticks: readonly { readonly y: number; readonly label: string }[];
  readonly categories: readonly { readonly x: number; readonly label: string }[];
  readonly bars: readonly {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly series: number;
  }[];
  readonly lines: readonly { readonly series: number; readonly line: string; readonly area: string }[];
}

/** The smallest of 1, 2, 2.5 or 5 times a power of ten that is at least `value`, so ticks are round numbers. */
function niceCeiling(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((factor) => factor * power >= value) ?? 10;
  return step * power;
}

/** A row's value for a series, or 0 when it is missing or not a number. */
export function valueOf(row: ChartRow, key: string): number {
  const value = row[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Lays out a bar, line or area chart of `data` in a `width` × `height` box: four round ticks from zero to the largest
 * value, one band per row, and bars side by side within a band or one line per series through the bands' middles.
 *
 * @example
 * ```ts
 * const layout = chartLayout([{ month: "Jan", desktop: 186 }], "month", [{ key: "desktop", label: "Desktop" }], "bar");
 * layout.bars[0]; // { x, y, width, height, series: 0 }
 * ```
 */
export function chartLayout(
  data: readonly ChartRow[],
  index: string,
  series: readonly ChartSeries[],
  type: "bar" | "line" | "area",
  width = 600,
  height = 240,
): ChartLayout {
  const left = 40;
  const bottom = 24;
  const top = 8;
  const plot = { width: width - left, height: height - bottom - top };
  const max = niceCeiling(Math.max(0, ...data.flatMap((row) => series.map((one) => valueOf(row, one.key)))));
  const y = (value: number) => top + plot.height - (value / max) * plot.height;
  const band = data.length === 0 ? plot.width : plot.width / data.length;
  const ticks = [0, 1, 2, 3, 4].map((step) => {
    const value = (max / 4) * step;
    return { y: y(value), label: Number.isInteger(value) ? String(value) : value.toFixed(1) };
  });
  const categories = data.map((row, at) => ({ x: left + band * (at + 0.5), label: String(row[index] ?? "") }));
  if (type === "bar") {
    const gap = band * 0.2;
    const barWidth = series.length === 0 ? 0 : (band - gap) / series.length;
    const bars = data.flatMap((row, at) =>
      series.map((one, which) => {
        const value = valueOf(row, one.key);
        return {
          x: left + band * at + gap / 2 + barWidth * which,
          y: y(value),
          width: Math.max(1, barWidth - 2),
          height: top + plot.height - y(value),
          series: which,
        };
      }),
    );
    return { width, height, left, bottom, ticks, categories, bars, lines: [] };
  }
  const lines = series.map((one, which) => {
    const points = data.map(
      (row, at) => `${(left + band * (at + 0.5)).toFixed(1)},${y(valueOf(row, one.key)).toFixed(1)}`,
    );
    const line = points.length === 0 ? "" : `M${points.join("L")}`;
    const first = categories[0]?.x ?? left;
    const last = categories.at(-1)?.x ?? left;
    const base = (top + plot.height).toFixed(1);
    const area = points.length === 0 ? "" : `${line}L${last.toFixed(1)},${base}L${first.toFixed(1)},${base}Z`;
    return { series: which, line, area };
  });
  return { width, height, left, bottom, ticks, categories, bars: [], lines };
}
