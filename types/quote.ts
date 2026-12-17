import type { DraftQuote } from "./draft";
import type { PricingResult } from "./pricing";
import type { RoutingResult } from "./routing";

/**
 * pending_specialist -> pending_approver (only when an approver is required) -> approved.
 * A rejection at either step ends in rejected. Duplicates get no approval request.
 */
export type QuoteStatus = "pending_specialist" | "pending_approver" | "approved" | "rejected" | "duplicate";

/** A processed draft as stored in storage/quotes.json. */
export interface Quote {
  quote_id: string;
  status: QuoteStatus;
  /** Assigned specialist who signs off first (null only for duplicates). */
  specialist_id: string | null;
  draft: DraftQuote;
  pricing: PricingResult;
  routing: RoutingResult;
  updated_at: string;
}
