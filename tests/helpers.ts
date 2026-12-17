import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadApprovalRules } from "../services/approvalRules";
import { createAuditLog } from "../services/audit";
import { loadDrafts, processDrafts } from "../services/processDrafts";
import { createQuoteStore } from "../services/quoteStore";
import { loadReportingDb } from "../services/reportingDb";
import type { StockFetcher, StockItem } from "../types/stock";

const fixture = JSON.parse(readFileSync(path.resolve("data", "stock_fixture.json"), "utf8")) as Record<string, StockItem>;

/** Stock from data/stock_fixture.json, so tests never need the mock server. */
export const fixtureStock: StockFetcher = async (parts) => ({
  status: "ok",
  items: parts.filter((p) => fixture[p]).map((p) => fixture[p]),
  not_found: parts.filter((p) => !fixture[p]),
});

/** Fresh temp storage with all 10 sample drafts processed. */
export async function seedStores() {
  const dir = mkdtempSync(path.join(tmpdir(), "ridgeline-"));
  const db = loadReportingDb();
  const quotes = createQuoteStore(path.join(dir, "quotes.json"));
  const audit = createAuditLog(path.join(dir, "audit_log.json"));
  await processDrafts(loadDrafts(), { db, rules: loadApprovalRules(), fetchStock: fixtureStock, quotes, audit });
  return { db, quotes, audit };
}
