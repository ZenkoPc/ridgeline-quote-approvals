import type { DraftLine } from "../types/draft";
import type { ApprovalRules, ReviewFlag } from "../types/routing";
import type { StockClientOptions, StockFetcher, StockItem, StockResult } from "../types/stock";
import { hoursSince } from "./clock";
import { MemoryStore } from "./memoryStore";

// The stock API is an hourly snapshot, so a few minutes of caching never hides a newer reading.
const STOCK_CACHE_TTL_MS = 5 * 60_000;

function defaultOptions(): StockClientOptions {
  return {
    baseUrl: process.env.STOCK_API_URL ?? "http://localhost:8080",
    timeoutMs: 2000,
    retries: 3,
    backoffMs: 250,
    fetchFn: (input, init) => fetch(input, init),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

/**
 * Read-only GET to the stock API: one batch call per draft, with a timeout per attempt
 * and exponential backoff between retries. When retries run out the result is
 * "unavailable": the quote is flagged, never blocked and never guessed.
 */
export async function fetchStock(
  partNumbers: string[],
  options: Partial<StockClientOptions> = {},
): Promise<StockResult> {
  const { baseUrl, timeoutMs, retries, backoffMs, fetchFn, sleep } = { ...defaultOptions(), ...options };
  const url = `${baseUrl}/v1/stock?part_numbers=${encodeURIComponent(partNumbers.join(","))}`;
  let attempts = 0;

  for (let attempt = 0; attempt <= retries; attempt++) {
    attempts++;
    try {
      const response = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (response.ok) {
        const body = (await response.json()) as { items: StockItem[]; not_found: string[] };
        return { status: "ok", items: body.items, not_found: body.not_found };
      }
      if (response.status < 500) break; // a 4xx won't fix itself on retry
    } catch {
      // timeout or network error: retry
    }
    if (attempt < retries) await sleep(backoffMs * 2 ** attempt);
  }

  return { status: "unavailable", attempts };
}

/**
 * Wraps a stock fetcher with the in-memory cache: only parts not cached yet go to the API.
 * A cached `null` means the API said the part was not found.
 */
export function withStockCache(
  fetcher: StockFetcher,
  cache = new MemoryStore<StockItem | null>(STOCK_CACHE_TTL_MS),
): StockFetcher {
  return async (partNumbers) => {
    const missing = partNumbers.filter((p) => cache.get(p) === undefined);
    if (missing.length > 0) {
      const result = await fetcher(missing);
      if (result.status === "unavailable") return result;
      for (const item of result.items) cache.set(item.part_number, item);
      for (const part of result.not_found) cache.set(part, null);
    }

    const readings = partNumbers.map((p) => cache.get(p));
    return {
      status: "ok",
      items: readings.filter((r): r is StockItem => r != null),
      not_found: partNumbers.filter((_, i) => readings[i] === null),
    };
  };
}

/** Rules 9 and 10: missing, out of stock everywhere, or a stale reading go to the specialist. */
export function stockFlags(lines: DraftLine[], stock: StockResult, rules: ApprovalRules): ReviewFlag[] {
  if (stock.status === "unavailable") {
    return [{ line: null, reason: `stock unavailable after retries (${stock.attempts} attempts)` }];
  }

  const flags: ReviewFlag[] = [];
  for (const line of lines) {
    const item = stock.items.find((i) => i.part_number === line.part_number);
    if (!item) {
      flags.push({ line: line.line, reason: `part ${line.part_number} not found in stock API` });
      continue;
    }
    if (Object.values(item.warehouses).every((quantity) => quantity === 0)) {
      flags.push({ line: line.line, reason: "out of stock in all warehouses" });
    }
    const age = hoursSince(item.as_of);
    if (age > rules.stale_stock_hours) {
      flags.push({ line: line.line, reason: `stock reading is ${age.toFixed(1)}h old (as of ${item.as_of})` });
    }
  }
  return flags;
}
