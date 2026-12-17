/** Shapes of the read-only stock API (data/stock_api.md). */
export interface StockItem {
  part_number: string;
  warehouses: Record<string, number>;
  as_of: string;
}

export type StockResult =
  | { status: "ok"; items: StockItem[]; not_found: string[] }
  | { status: "unavailable"; attempts: number };

export type StockFetcher = (partNumbers: string[]) => Promise<StockResult>;

export interface StockClientOptions {
  baseUrl: string;
  timeoutMs: number;
  retries: number;
  /** First backoff wait; it doubles on every retry. */
  backoffMs: number;
  fetchFn: typeof fetch;
  sleep: (ms: number) => Promise<void>;
}
