// Business clock, fixed by the challenge: Monday, October 12, 2026, 09:30 Central (CDT, UTC-5).
// Every service reads the time from here, never from `new Date()` directly.
const FIXED_NOW = "2026-10-12T09:30:00-05:00";

export function now(): Date {
  return new Date(FIXED_NOW);
}

/** The current time as an ISO timestamp in Central time, for audit entries and stored records. */
export function nowIso(): string {
  return FIXED_NOW;
}

/** Real elapsed milliseconds, only for in-memory cache expiry: the fixed business clock never moves. */
export function elapsedMs(): number {
  return performance.now();
}

/** Today's date in Central time as YYYY-MM-DD, the format the reporting DB uses. */
export function today(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(now());
}

export function hoursSince(isoTimestamp: string): number {
  return (now().getTime() - new Date(isoTimestamp).getTime()) / 3_600_000;
}
