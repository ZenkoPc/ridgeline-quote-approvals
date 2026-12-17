import path from "node:path";
import type { AuditEntry } from "../types/audit";
import type { AuditLog } from "../types/store";
import { nowIso } from "./clock";
import { readJsonFile, STORAGE_DIR, writeJsonFile } from "./jsonStore";

/** Append-only audit log: entries are added, never changed or removed. */
export function createAuditLog(file = path.join(STORAGE_DIR, "audit_log.json")): AuditLog {
  const all = () => readJsonFile<AuditEntry[]>(file, []);

  return {
    list: (quoteId) => all().filter((e) => quoteId === undefined || e.quote_id === quoteId),
    record(entry) {
      const entries = all();
      const saved: AuditEntry = {
        seq: (entries.at(-1)?.seq ?? 0) + 1,
        at: nowIso(),
        actor: entry.actor,
        action: entry.action,
        quote_id: entry.quote_id,
        reason: entry.reason,
        before: entry.before,
        after: entry.after,
      };
      entries.push(saved);
      writeJsonFile(file, entries);
      return saved;
    },
  };
}
