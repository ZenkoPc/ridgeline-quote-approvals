import type { ReportingDb } from "./reporting";
import type { StockFetcher } from "./stock";
import type { AuditLog, QuoteStore } from "./store";

/** config/approval-rules.json: read at runtime so rules change without a code release. */
export interface ApprovalRules {
  specialist_only_max_discount_pct: number;
  vp_discount_threshold_pct: number;
  manager_net_total_threshold: number;
  min_extraction_confidence: number;
  stale_stock_hours: number;
  stale_reporting_export_hours: number;
  duplicate_window_hours: number;
}

/** `line` is null when the flag is about the whole quote. */
export interface ReviewFlag {
  line: number | null;
  reason: string;
}

export type ApprovalTier = "specialist_only" | "regional_manager" | "vp_sales";

export interface RoutingInput {
  effective_discount_pct: number;
  net_total: number;
  region: string;
  /** The specialist who signs off first; null only when no specialist is available. */
  specialist_id: string | null;
}

export interface RoutingDecision {
  status: "specialist_only" | "approver_required";
  approver_id: string | null;
  flags: ReviewFlag[];
  /** Why it was routed this way, for the audit log. */
  reason: string;
}

/** One row of outputs/routing_results.json. */
export interface RoutingResult {
  draft_id: string;
  status: "specialist_only" | "approver_required" | "duplicate";
  net_total: number | null;
  effective_discount_pct: number | null;
  approver_id: string | null;
  specialist_review_flags: ReviewFlag[];
  duplicate_of: string | null;
}

export interface PipelineDeps {
  db: ReportingDb;
  rules: ApprovalRules;
  fetchStock: StockFetcher;
  quotes: QuoteStore;
  audit: AuditLog;
}
