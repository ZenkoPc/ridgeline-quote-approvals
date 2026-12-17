import { describe, expect, it } from "vitest";
import { loadApprovalRules } from "../services/approvalRules";
import { priceDraft } from "../services/pricing";
import { loadDrafts } from "../services/processDrafts";
import { loadReportingDb } from "../services/reportingDb";

const db = loadReportingDb();
const rules = loadApprovalRules();
const draft = (id: string) => loadDrafts().find((d) => d.draft_id === id)!;

describe("pricing", () => {
  it("uses a valid contract price, falls back to list price on an expired contract and flags it (DQ-24107)", () => {
    const result = priceDraft(draft("DQ-24107"), db, rules);

    expect(result.lines.map((l) => l.price_source)).toEqual(["list", "list", "contract", "list"]);
    expect(result.net_total).toBe(456.54);
    expect(result.effective_discount_pct).toBe(15.38);
    expect(result.flags).toEqual([{ line: 1, reason: "contract price expired on 2025-12-31, list price used" }]);
  });

  it("flags a part missing from the reporting DB and leaves it out of the totals", () => {
    const base = draft("DQ-24101");
    const unknownLine = {
      line: 4,
      part_number: "RL000000",
      description: "not in products.csv",
      quantity: 5,
      unit: "EA",
      extraction_confidence: 0.97,
    };

    const result = priceDraft({ ...base, lines: [...base.lines, unknownLine] }, db, rules);

    expect(result.net_total).toBe(435.23);
    expect(result.flags).toEqual([
      { line: 4, reason: "part RL000000 not found in reporting database, left out of totals" },
    ]);
  });
});
