// app/stats.ts: two loads of the dashboard, one fast and one slow
export interface Stats {
  readonly orders: number;
  readonly revenue: number;
}

export interface Report {
  readonly month: string;
  readonly total: number;
}

/** Counts from the database: quick. */
export function todayStats(): Promise<Stats> {
  return Promise.resolve({ orders: 42, revenue: 1_280 });
}

/** A report from another service: about a second. */
export async function monthlyReport(): Promise<readonly Report[]> {
  const response = await fetch("https://reports.example.com/monthly", { signal: AbortSignal.timeout(5_000) });
  return (await response.json()) as Report[];
}
