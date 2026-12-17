export type AuditAction =
  | "draft_received"
  | "quote_priced"
  | "stock_checked"
  | "duplicate_detected"
  | "quote_routed"
  | "specialist_signed_off"
  | "quote_approved"
  | "quote_rejected";

/** One entry of storage/audit_log.json: who, what, when, why, and the state before and after. */
export interface AuditEntry {
  seq: number;
  /** When, from the fixed business clock; `seq` keeps the order. */
  at: string;
  /** Who: a user id, or "system" for the processing pipeline. */
  actor: string;
  action: AuditAction;
  quote_id: string;
  /** Why. */
  reason: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export type NewAuditEntry = Omit<AuditEntry, "seq" | "at">;
