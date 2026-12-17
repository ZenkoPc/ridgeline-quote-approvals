import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadApprovalRules } from "../services/approvalRules";
import { createAuditLog } from "../services/audit";
import { loadDrafts, processDrafts } from "../services/processDrafts";
import { createQuoteStore } from "../services/quoteStore";
import { loadReportingDb } from "../services/reportingDb";
import { fixtureStock } from "./helpers";

describe("processing drafts", () => {
  it("saves every draft as a quote with an audit trail, and re-processing changes nothing", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ridgeline-"));
    const quotes = createQuoteStore(path.join(dir, "quotes.json"));
    const audit = createAuditLog(path.join(dir, "audit_log.json"));
    const deps = { db: loadReportingDb(), rules: loadApprovalRules(), fetchStock: fixtureStock, quotes, audit };
    const drafts = loadDrafts().filter((d) => d.draft_id === "DQ-24102" || d.draft_id === "DQ-24110");

    await processDrafts(drafts, deps);

    expect(quotes.list().map((q) => [q.quote_id, q.status, q.specialist_id])).toEqual([
      ["DQ-24102", "pending_specialist", "S01"],
      ["DQ-24110", "duplicate", null],
    ]);
    expect(audit.list().map((e) => `${e.quote_id} ${e.action}`)).toEqual([
      "DQ-24102 draft_received",
      "DQ-24102 quote_priced",
      "DQ-24102 stock_checked",
      "DQ-24102 quote_routed",
      "DQ-24110 draft_received",
      "DQ-24110 quote_priced",
      "DQ-24110 duplicate_detected",
    ]);
    expect(audit.list("DQ-24102").at(-1)).toMatchObject({
      actor: "system",
      reason: "effective discount 18.00% > 15%: specialist S01 signs off first, then regional manager for West, U01",
      before: { status: "received", specialist_id: null, approver_id: null },
      after: { status: "pending_specialist", specialist_id: "S01", approver_id: "U01" },
    });

    await processDrafts(drafts, deps);
    expect(audit.list()).toHaveLength(7);
  });
});
