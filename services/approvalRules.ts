import { readFileSync } from "node:fs";
import path from "node:path";
import type { ApprovalRules } from "../types/routing";

/** Read at runtime, not imported, so Ridgeline can change thresholds without a code release. */
export function loadApprovalRules(file = path.resolve("config", "approval-rules.json")): ApprovalRules {
  return JSON.parse(readFileSync(file, "utf8")) as ApprovalRules;
}
