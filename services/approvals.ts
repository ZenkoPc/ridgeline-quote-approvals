import type { ApiDeps, ApprovalErrorCode, DecisionInput, QuoteSummary } from "../types/approval";
import type { AuditAction, AuditEntry } from "../types/audit";
import type { Quote, QuoteStatus } from "../types/quote";
import type { Approver } from "../types/reporting";
import { nowIso } from "./clock";

export class ApprovalError extends Error {
  readonly code: ApprovalErrorCode;

  constructor(code: ApprovalErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** Who has to act right now: the assigned specialist first, then the routed approver. */
export function waitingOn(quote: Quote): string | null {
  if (quote.status === "pending_specialist") return quote.specialist_id;
  if (quote.status === "pending_approver") return quote.routing.approver_id;
  return null;
}

export function summarize(quote: Quote): QuoteSummary {
  return {
    quote_id: quote.quote_id,
    status: quote.status,
    customer_id: quote.draft.customer_id,
    net_total: quote.routing.net_total,
    effective_discount_pct: quote.routing.effective_discount_pct,
    specialist_id: quote.specialist_id,
    approver_id: quote.routing.approver_id,
    waiting_on: waitingOn(quote),
    review_flags: quote.routing.specialist_review_flags.length,
  };
}

export function listQuotes(deps: ApiDeps, status?: string): QuoteSummary[] {
  return deps.quotes
    .list()
    .filter((q) => status === undefined || q.status === status)
    .map(summarize);
}

export function getQuote(deps: ApiDeps, quoteId: string): Quote {
  const quote = deps.quotes.get(quoteId);
  if (!quote) throw new ApprovalError("not_found", `quote ${quoteId} not found`);
  return quote;
}

export function getAuditTrail(deps: ApiDeps, quoteId: string): AuditEntry[] {
  getQuote(deps, quoteId);
  return deps.audit.list(quoteId);
}

function parseDecision(body: unknown): DecisionInput {
  const { decision, reason } = (body ?? {}) as Partial<Record<keyof DecisionInput, unknown>>;
  if (decision !== "approve" && decision !== "reject") {
    throw new ApprovalError("invalid_request", 'decision must be "approve" or "reject"');
  }
  if (typeof reason !== "string" || reason.trim() === "") {
    throw new ApprovalError("invalid_request", "reason is required");
  }
  return { decision, reason: reason.trim() };
}

/**
 * Records one person's decision. Only the person the quote is waiting on can decide:
 * the assigned specialist first, then the routed approver (backup already applied).
 * Nobody else can step in, and a decided quote can't be decided again.
 */
export function decideQuote(deps: ApiDeps, quoteId: string, user: Approver, body: unknown): Quote {
  const quote = getQuote(deps, quoteId);
  const decider = waitingOn(quote);

  if (decider === null) {
    throw new ApprovalError("conflict", `quote ${quoteId} is ${quote.status}; no decision is pending`);
  }
  if (user.approver_id !== decider) {
    if (quote.status === "pending_specialist" && user.approver_id === quote.routing.approver_id) {
      throw new ApprovalError("conflict", `quote ${quoteId} needs specialist ${decider} to sign off first`);
    }
    throw new ApprovalError("forbidden", `${user.approver_id} cannot decide quote ${quoteId}; it is waiting on ${decider}`);
  }

  const { decision, reason } = parseDecision(body);
  const needsApprover = quote.status === "pending_specialist" && quote.routing.status === "approver_required";

  let next: QuoteStatus = "approved";
  let action: AuditAction = "quote_approved";
  if (decision === "reject") {
    next = "rejected";
    action = "quote_rejected";
  } else if (needsApprover) {
    next = "pending_approver";
    action = "specialist_signed_off";
  }

  const updated: Quote = { ...quote, status: next, updated_at: nowIso() };
  deps.quotes.save(updated);
  deps.audit.record({
    quote_id: quoteId,
    actor: user.approver_id,
    action,
    reason,
    before: { status: quote.status, waiting_on: decider },
    after: { status: next, waiting_on: waitingOn(updated) },
  });
  return updated;
}
