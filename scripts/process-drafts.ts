import { existsSync } from "node:fs";
import { loadApprovalRules } from "../services/approvalRules";
import { createAuditLog } from "../services/audit";
import { loadDrafts, processDrafts, writeRoutingResults } from "../services/processDrafts";
import { createQuoteStore } from "../services/quoteStore";
import { loadReportingDb } from "../services/reportingDb";
import { fetchStock, withStockCache } from "../services/stock";

if (existsSync(".env")) process.loadEnvFile(".env");

async function main() {
  const quotes = createQuoteStore();
  const audit = createAuditLog();
  const results = await processDrafts(loadDrafts(), {
    db: loadReportingDb(),
    rules: loadApprovalRules(),
    fetchStock: withStockCache((partNumbers) => fetchStock(partNumbers)),
    quotes,
    audit,
  });
  const file = writeRoutingResults(results);

  console.table(
    results.map((r) => ({
      draft: r.draft_id,
      status: r.status,
      net_total: r.net_total,
      discount_pct: r.effective_discount_pct,
      approver: r.approver_id,
      flags: r.specialist_review_flags.map((f) => `L${f.line ?? "-"}: ${f.reason}`).join("; "),
      duplicate_of: r.duplicate_of,
    })),
  );
  console.log(`Wrote ${results.length} results to ${file}`);
  console.log(`Storage: ${quotes.list().length} quotes, ${audit.list().length} audit entries (storage/)`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
