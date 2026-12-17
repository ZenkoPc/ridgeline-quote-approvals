import type { DraftQuote } from "../types/draft";
import type { Quote } from "../types/quote";
import type { Approver } from "../types/reporting";
import type { ApprovalRules, ApprovalTier, ReviewFlag, RoutingDecision, RoutingInput } from "../types/routing";
import { today } from "./clock";

/** Rule 8: lines below the minimum extraction confidence go to the specialist. */
export function confidenceFlags(draft: DraftQuote, rules: ApprovalRules): ReviewFlag[] {
  return draft.lines
    .filter((l) => l.extraction_confidence < rules.min_extraction_confidence)
    .map((l) => ({
      line: l.line,
      reason: `extraction confidence ${l.extraction_confidence} is below ${rules.min_extraction_confidence}`,
    }));
}

/** The approval table from approval_rules.md, with thresholds from config. */
export function approvalTier(effectiveDiscountPct: number, netTotal: number, rules: ApprovalRules): ApprovalTier {
  if (effectiveDiscountPct > rules.vp_discount_threshold_pct) return "vp_sales";
  if (
    effectiveDiscountPct > rules.specialist_only_max_discount_pct ||
    netTotal >= rules.manager_net_total_threshold
  ) {
    return "regional_manager";
  }
  return "specialist_only";
}

function isOutOfOffice(approver: Approver, day: string): boolean {
  const { out_of_office_from: from, out_of_office_to: to } = approver;
  return from !== null && to !== null && from <= day && day <= to;
}

/** Rule 7: follow the backup chain until someone is in the office. Null when nobody is. */
export function resolveApprover(approverId: string, approvers: Approver[]): string | null {
  const day = today();
  const seen = new Set<string>();
  let current = approvers.find((a) => a.approver_id === approverId);

  while (current && !seen.has(current.approver_id)) {
    if (!isOutOfOffice(current, day)) return current.approver_id;
    seen.add(current.approver_id);
    const backupId = current.backup_approver_id;
    current = approvers.find((a) => a.approver_id === backupId);
  }
  return null;
}

/**
 * Every quote is signed off by a specialist first, so every quote gets one: the in-office
 * specialist with the fewest open quotes (ties go to the lowest id), spreading work evenly.
 */
export function assignSpecialist(approvers: Approver[], quotes: Quote[]): string | null {
  const day = today();
  const openQuotes = (specialistId: string) =>
    quotes.filter((q) => q.status === "pending_specialist" && q.specialist_id === specialistId).length;

  const available = approvers
    .filter((a) => a.role === "quote_specialist" && !isOutOfOffice(a, day))
    .sort((a, b) => openQuotes(a.approver_id) - openQuotes(b.approver_id) || a.approver_id.localeCompare(b.approver_id));
  return available[0]?.approver_id ?? null;
}

const pct = (value: number) => `${value.toFixed(2)}%`;
const usd = (value: number) =>
  `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Which rule picked the tier, in words, e.g. "effective discount 18.00% > 15%". */
function tierReason(tier: ApprovalTier, quote: RoutingInput, rules: ApprovalRules): string {
  const discount = `effective discount ${pct(quote.effective_discount_pct)}`;
  const net = `net total ${usd(quote.net_total)}`;
  if (tier === "vp_sales") return `${discount} > ${rules.vp_discount_threshold_pct}%`;
  if (tier === "regional_manager") {
    return quote.effective_discount_pct > rules.specialist_only_max_discount_pct
      ? `${discount} > ${rules.specialist_only_max_discount_pct}%`
      : `${net} >= ${usd(rules.manager_net_total_threshold)}`;
  }
  return `${discount} <= ${rules.specialist_only_max_discount_pct}% and ${net} < ${usd(rules.manager_net_total_threshold)}`;
}

export function routeQuote(quote: RoutingInput, approvers: Approver[], rules: ApprovalRules): RoutingDecision {
  const tier = approvalTier(quote.effective_discount_pct, quote.net_total, rules);
  const why = tierReason(tier, quote, rules);
  const specialist = quote.specialist_id ?? "no available quote specialist";
  const specialistFlags: ReviewFlag[] = quote.specialist_id
    ? []
    : [{ line: null, reason: "no available quote specialist" }];

  // Specialist-only quotes are approved by their assigned specialist, so they always have an approver.
  if (tier === "specialist_only") {
    return {
      status: "specialist_only",
      approver_id: quote.specialist_id,
      flags: specialistFlags,
      reason: `${why}: specialist sign-off only, assigned to ${specialist}`,
    };
  }

  const required =
    tier === "vp_sales"
      ? approvers.find((a) => a.role === "vp_sales")
      : approvers.find((a) => a.role === "regional_manager" && a.region === quote.region);
  const approverId = required ? resolveApprover(required.approver_id, approvers) : null;
  const who = tier === "vp_sales" ? "VP of Sales" : `regional manager for ${quote.region || "unknown region"}`;

  const first = `specialist ${specialist} signs off first, then`;

  if (required && approverId) {
    const assigned =
      approverId === required.approver_id
        ? approverId
        : `${required.approver_id} is out of office, routed to backup ${approverId}`;
    return {
      status: "approver_required",
      approver_id: approverId,
      flags: specialistFlags,
      reason: `${why}: ${first} ${who}, ${assigned}`,
    };
  }

  const missing = `no available ${who}, including backups`;
  return {
    status: "approver_required",
    approver_id: null,
    flags: [...specialistFlags, { line: null, reason: missing }],
    reason: `${why}: ${first} ${missing}`,
  };
}

const linesKey = (draft: DraftQuote): string =>
  draft.lines
    .map((l) => `${l.part_number}|${l.quantity}|${l.unit}`)
    .sort()
    .join(",");

/** Rule 11: same rfq_id and same lines as a draft received within the duplicate window. */
export function findDuplicate(draft: DraftQuote, earlierDrafts: DraftQuote[], rules: ApprovalRules): string | null {
  const key = linesKey(draft);
  const receivedAt = new Date(draft.created_at).getTime();

  const original = earlierDrafts.find((other) => {
    const hoursApart = (receivedAt - new Date(other.created_at).getTime()) / 3_600_000;
    return (
      other.draft_id !== draft.draft_id &&
      other.rfq_id === draft.rfq_id &&
      hoursApart >= 0 &&
      hoursApart <= rules.duplicate_window_hours &&
      linesKey(other) === key
    );
  });
  return original?.draft_id ?? null;
}
