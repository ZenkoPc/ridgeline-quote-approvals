import { readFileSync } from "node:fs";
import path from "node:path";
import type { AuditAction } from "../types/audit";
import type { DraftQuote } from "../types/draft";
import type { PipelineDeps, ReviewFlag, RoutingResult } from "../types/routing";
import { nowIso } from "./clock";
import { writeJsonFile } from "./jsonStore";
import { priceDraft } from "./pricing";
import { assignSpecialist, confidenceFlags, findDuplicate, routeQuote } from "./routing";
import { stockFlags } from "./stock";

const SYSTEM_ACTOR = "system";

export function loadDrafts(file = path.resolve("data", "draft_quotes.json")): DraftQuote[] {
  return (JSON.parse(readFileSync(file, "utf8")) as { drafts: DraftQuote[] }).drafts;
}

// Line flags in line order, whole-quote flags (line null) last.
const byLine = (a: ReviewFlag, b: ReviewFlag) =>
  (a.line ?? Number.MAX_SAFE_INTEGER) - (b.line ?? Number.MAX_SAFE_INTEGER);

/**
 * Pricing, then stock check, then routing, for each draft in order. Every step is audited
 * and every processed draft is saved as a quote. Only reads the reporting DB and the stock
 * API; never writes to either.
 */
export async function processDrafts(drafts: DraftQuote[], deps: PipelineDeps): Promise<RoutingResult[]> {
  const { db, rules, fetchStock, quotes, audit } = deps;
  const results: RoutingResult[] = [];

  for (const draft of drafts) {
    // Processed in an earlier run: keep its stored state (never reset an approval) and log nothing new.
    const existing = quotes.get(draft.draft_id);
    if (existing) {
      results.push(existing.routing);
      continue;
    }

    const log = (
      action: AuditAction,
      reason: string,
      before: Record<string, unknown> | null,
      after: Record<string, unknown>,
    ) => audit.record({ quote_id: draft.draft_id, actor: SYSTEM_ACTOR, action, reason, before, after });

    log(
      "draft_received",
      `draft for ${draft.rfq_id} from the extraction team, prepared by ${draft.prepared_by}`,
      null,
      { status: "received" },
    );

    const pricing = priceDraft(draft, db, rules);
    const contractLines = pricing.lines.filter((l) => l.price_source === "contract").length;
    log(
      "quote_priced",
      `${contractLines} contract and ${pricing.lines.length - contractLines} list prices from the reporting export of ` +
        `${db.exported_at}, ${draft.proposed_discount_pct}% proposed discount applied`,
      { net_total: null, effective_discount_pct: null },
      {
        list_total: pricing.list_total,
        net_total: pricing.net_total,
        effective_discount_pct: pricing.effective_discount_pct,
        flags: pricing.flags,
      },
    );

    // A duplicate gets no stock check and no approval request.
    const originals = quotes.list().filter((q) => q.status !== "duplicate").map((q) => q.draft);
    const duplicateOf = findDuplicate(draft, originals, rules);
    if (duplicateOf) {
      const routing: RoutingResult = {
        draft_id: draft.draft_id,
        status: "duplicate",
        net_total: pricing.net_total,
        effective_discount_pct: pricing.effective_discount_pct,
        approver_id: null,
        specialist_review_flags: [],
        duplicate_of: duplicateOf,
      };
      log(
        "duplicate_detected",
        `same rfq_id ${draft.rfq_id} and same lines as ${duplicateOf} within ${rules.duplicate_window_hours}h; ` +
          "no approval request created",
        { status: "received" },
        { status: "duplicate", duplicate_of: duplicateOf },
      );
      quotes.save({
        quote_id: draft.draft_id,
        status: "duplicate",
        specialist_id: null,
        draft,
        pricing,
        routing,
        updated_at: nowIso(),
      });
      results.push(routing);
      continue;
    }

    const stock = await fetchStock(draft.lines.map((l) => l.part_number));
    const stockReviewFlags = stockFlags(draft.lines, stock, rules);
    log(
      "stock_checked",
      stock.status === "ok"
        ? `${stock.items.length} stock readings, ${stock.not_found.length} parts not found`
        : `stock API unavailable after ${stock.attempts} attempts`,
      { stock: null },
      { stock: stock.status, flags: stockReviewFlags },
    );

    const region = db.customers.get(draft.customer_id)?.region ?? "";
    const specialistId = assignSpecialist(db.approvers, quotes.list());
    const decision = routeQuote(
      {
        effective_discount_pct: pricing.effective_discount_pct,
        net_total: pricing.net_total,
        region,
        specialist_id: specialistId,
      },
      db.approvers,
      rules,
    );
    const routing: RoutingResult = {
      draft_id: draft.draft_id,
      status: decision.status,
      net_total: pricing.net_total,
      effective_discount_pct: pricing.effective_discount_pct,
      approver_id: decision.approver_id,
      specialist_review_flags: [
        ...confidenceFlags(draft, rules),
        ...pricing.flags,
        ...stockReviewFlags,
        ...decision.flags,
      ].sort(byLine),
      duplicate_of: null,
    };
    log(
      "quote_routed",
      decision.reason,
      { status: "received", specialist_id: null, approver_id: null },
      {
        status: "pending_specialist",
        routing_status: routing.status,
        specialist_id: specialistId,
        approver_id: routing.approver_id,
        specialist_review_flags: routing.specialist_review_flags,
      },
    );
    quotes.save({
      quote_id: draft.draft_id,
      status: "pending_specialist",
      specialist_id: specialistId,
      draft,
      pricing,
      routing,
      updated_at: nowIso(),
    });
    results.push(routing);
  }

  return results;
}

export function writeRoutingResults(
  results: RoutingResult[],
  file = path.resolve("outputs", "routing_results.json"),
): string {
  writeJsonFile(file, results);
  return file;
}
