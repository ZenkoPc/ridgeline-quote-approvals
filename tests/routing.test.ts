import { describe, expect, it } from "vitest";
import { loadApprovalRules } from "../services/approvalRules";
import { loadDrafts } from "../services/processDrafts";
import { loadReportingDb } from "../services/reportingDb";
import { assignSpecialist, findDuplicate, routeQuote } from "../services/routing";
import type { Quote } from "../types/quote";

const { approvers } = loadReportingDb();
const rules = loadApprovalRules();

describe("approval routing", () => {
  it.each([
    { name: "specialist only at exactly 15% and under $25k, approved by the assigned specialist", discount: 15, net: 24999.99, region: "West", status: "specialist_only", approver: "S01" },
    { name: "regional manager above 15%", discount: 15.01, net: 100, region: "West", status: "approver_required", approver: "U01" },
    { name: "regional manager at $25k net, even with a small discount", discount: 5, net: 25000, region: "East", status: "approver_required", approver: "U03" },
    { name: "VP of Sales above 25%", discount: 25.01, net: 100, region: "West", status: "approver_required", approver: "U05" },
  ])("$name", ({ discount, net, region, status, approver }) => {
    const quote = { effective_discount_pct: discount, net_total: net, region, specialist_id: "S01" };

    expect(routeQuote(quote, approvers, rules)).toMatchObject({ status, approver_id: approver, flags: [] });
  });

  it("routes to the backup when the regional manager is out of office (U02 -> U04)", () => {
    const quote = { effective_discount_pct: 18, net_total: 1000, region: "Central", specialist_id: "S01" };

    expect(routeQuote(quote, approvers, rules).approver_id).toBe("U04");
  });

  it("assigns every quote to the in-office specialist with the fewest open quotes", () => {
    const open = (specialist_id: string) => ({ status: "pending_specialist", specialist_id }) as Quote;
    const quotes = [open("S01"), open("S01"), open("S02"), open("S03")];

    // S02 and S03 tie on 1 open quote: lowest id wins.
    expect(assignSpecialist(approvers, quotes)).toBe("S02");

    // S02 out of office today: the next least-loaded specialist gets it.
    const s02Away = approvers.map((a) =>
      a.approver_id === "S02" ? { ...a, out_of_office_from: "2026-10-12", out_of_office_to: "2026-10-13" } : a,
    );
    expect(assignSpecialist(s02Away, quotes)).toBe("S03");
  });

  it("marks a resubmitted draft as a duplicate of the original (DQ-24110 -> DQ-24102)", () => {
    const drafts = loadDrafts();
    const original = drafts.find((d) => d.draft_id === "DQ-24102")!;
    const resubmitted = drafts.find((d) => d.draft_id === "DQ-24110")!;

    expect(findDuplicate(resubmitted, [original], rules)).toBe("DQ-24102");
  });
});
