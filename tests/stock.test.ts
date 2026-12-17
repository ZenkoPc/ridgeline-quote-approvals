import { describe, expect, it, vi } from "vitest";
import { loadApprovalRules } from "../services/approvalRules";
import { MemoryStore } from "../services/memoryStore";
import { fetchStock, stockFlags, withStockCache } from "../services/stock";
import type { DraftLine } from "../types/draft";
import type { StockResult } from "../types/stock";

const rules = loadApprovalRules();
const line = (n: number, part_number: string): DraftLine => ({
  line: n,
  part_number,
  description: "",
  quantity: 1,
  unit: "EA",
  extraction_confidence: 0.97,
});

describe("stock check", () => {
  it("retries 503s with exponential backoff, then marks stock unavailable instead of guessing", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ error: "service_unavailable" }), { status: 503 }));
    const sleep = vi.fn(async (_ms: number) => {});

    const result = await fetchStock(["RL104165"], { baseUrl: "http://stock.test", fetchFn, sleep });

    expect(fetchFn).toHaveBeenCalledTimes(4);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([250, 500, 1000]);
    expect(stockFlags([line(1, "RL104165")], result, rules)).toEqual([
      { line: null, reason: "stock unavailable after retries (4 attempts)" },
    ]);
  });

  it("flags parts not found, out of stock in every warehouse, or with a stale reading", () => {
    const stock: StockResult = {
      status: "ok",
      not_found: ["RL120374"],
      items: [
        { part_number: "RL110322", warehouses: { DAL: 0, PHX: 0, ATL: 0 }, as_of: "2026-10-12T08:00:00-05:00" },
        { part_number: "RL107944", warehouses: { DAL: 92, PHX: 101, ATL: 33 }, as_of: "2026-10-10T08:00:00-05:00" },
        { part_number: "RL171482", warehouses: { DAL: 101, PHX: 91, ATL: 66 }, as_of: "2026-10-12T08:00:00-05:00" },
      ],
    };
    const lines = [line(1, "RL120374"), line(2, "RL110322"), line(3, "RL107944"), line(4, "RL171482")];

    expect(stockFlags(lines, stock, rules)).toEqual([
      { line: 1, reason: "part RL120374 not found in stock API" },
      { line: 2, reason: "out of stock in all warehouses" },
      { line: 3, reason: "stock reading is 49.5h old (as of 2026-10-10T08:00:00-05:00)" },
    ]);
  });

  it("only asks the stock API for parts that are not cached in memory yet", async () => {
    const reading = (part_number: string) => ({ part_number, warehouses: { DAL: 5 }, as_of: "2026-10-12T08:00:00-05:00" });
    const fetcher = vi.fn(
      async (parts: string[]): Promise<StockResult> => ({
        status: "ok",
        items: parts.filter((p) => p !== "RL000000").map(reading),
        not_found: parts.filter((p) => p === "RL000000"),
      }),
    );
    const cachedFetch = withStockCache(fetcher, new MemoryStore(60_000));

    await cachedFetch(["RL104165", "RL000000"]);
    const second = await cachedFetch(["RL104165", "RL000000", "RL134671"]);

    expect(fetcher.mock.calls).toEqual([[["RL104165", "RL000000"]], [["RL134671"]]]);
    expect(second).toEqual({
      status: "ok",
      items: [reading("RL104165"), reading("RL134671")],
      not_found: ["RL000000"],
    });
  });
});
