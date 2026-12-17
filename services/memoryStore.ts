import type { MemoryEntry } from "../types/store";
import { elapsedMs } from "./clock";

/** Short-lived, in-process cache. Entries disappear after `ttlMs`; nothing survives a restart. */
export class MemoryStore<T> {
  private readonly entries = new Map<string, MemoryEntry<T>>();
  private readonly ttlMs: number;
  private readonly nowMs: () => number;

  constructor(ttlMs: number, nowMs: () => number = elapsedMs) {
    this.ttlMs = ttlMs;
    this.nowMs = nowMs;
  }

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (this.nowMs() >= entry.expires_at_ms) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    this.entries.set(key, { value, expires_at_ms: this.nowMs() + this.ttlMs });
  }
}
