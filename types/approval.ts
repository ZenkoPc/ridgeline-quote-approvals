import type { QuoteStatus } from "./quote";
import type { ReportingDb } from "./reporting";
import type { AuditLog, QuoteStore } from "./store";

export type DecisionType = "approve" | "reject";

/** Body of POST /v1/quotes/:quoteId/approvals. `reason` is required: every audit entry says why. */
export interface DecisionInput {
  decision: DecisionType;
  reason: string;
}

/** Service-level error codes; the HTTP layer maps them to status codes. */
export type ApprovalErrorCode = "invalid_request" | "not_found" | "forbidden" | "conflict";

export interface QuoteSummary {
  quote_id: string;
  status: QuoteStatus;
  customer_id: string;
  net_total: number | null;
  effective_discount_pct: number | null;
  specialist_id: string | null;
  approver_id: string | null;
  /** Who has to act next; null once the quote is decided or a duplicate. */
  waiting_on: string | null;
  review_flags: number;
}

export interface ApiDeps {
  db: ReportingDb;
  quotes: QuoteStore;
  audit: AuditLog;
}
