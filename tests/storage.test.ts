import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createAuditLog } from "../services/audit";
import { MemoryStore } from "../services/memoryStore";

describe("storage", () => {
  it("expires in-memory entries after their TTL", () => {
    let nowMs = 0;
    const store = new MemoryStore<string>(1000, () => nowMs);
    store.set("RL104165", "reading");

    nowMs = 999;
    expect(store.get("RL104165")).toBe("reading");
    nowMs = 1000;
    expect(store.get("RL104165")).toBeUndefined();
  });

  it("appends audit entries with who, what, when, why and before/after, keeping earlier ones", () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "ridgeline-")), "audit_log.json");
    const audit = createAuditLog(file);

    audit.record({ quote_id: "DQ-1", actor: "system", action: "draft_received", reason: "new draft", before: null, after: { status: "received" } });
    audit.record({ quote_id: "DQ-1", actor: "system", action: "quote_routed", reason: "within limits", before: { status: "received" }, after: { status: "pending_specialist" } });

    // Read back through a fresh instance to prove it was persisted.
    expect(createAuditLog(file).list("DQ-1")).toEqual([
      { seq: 1, at: "2026-10-12T09:30:00-05:00", actor: "system", action: "draft_received", quote_id: "DQ-1", reason: "new draft", before: null, after: { status: "received" } },
      { seq: 2, at: "2026-10-12T09:30:00-05:00", actor: "system", action: "quote_routed", quote_id: "DQ-1", reason: "within limits", before: { status: "received" }, after: { status: "pending_specialist" } },
    ]);
  });
});
