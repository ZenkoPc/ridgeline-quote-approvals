import type { AuditEntry, NewAuditEntry } from "./audit";
import type { Quote } from "./quote";

export interface MemoryEntry<T> {
  value: T;
  expires_at_ms: number;
}

export interface QuoteStore {
  list(): Quote[];
  get(quoteId: string): Quote | undefined;
  save(quote: Quote): void;
}

/** Append-only: there is no way to change or delete an entry. */
export interface AuditLog {
  list(quoteId?: string): AuditEntry[];
  record(entry: NewAuditEntry): AuditEntry;
}
