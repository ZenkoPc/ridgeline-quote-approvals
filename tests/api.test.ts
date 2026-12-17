import type { Express } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { seedStores } from "./helpers";

// Seeded assignments (all 10 sample drafts processed):
//   DQ-24101 specialist only, specialist S01
//   DQ-24102 specialist S02, then regional manager West U01
//   DQ-24106 specialist S03, then backup U04 (U02 is out of office)
//   DQ-24110 duplicate of DQ-24102
let app: Express;

beforeEach(async () => {
  app = createApp(await seedStores());
});

const decide = (userId: string, quoteId: string, decision = "approve", reason = "checked") =>
  request(app).post(`/v1/quotes/${quoteId}/approvals`).set("x-user-id", userId).send({ decision, reason });

const auditTrail = async (quoteId: string) =>
  (await request(app).get(`/v1/quotes/${quoteId}/audit-log`).set("x-user-id", "U05")).body.entries;

describe("authentication", () => {
  it("rejects a request without the x-user-id header (401)", async () => {
    const res = await request(app).get("/v1/quotes");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "unauthenticated", message: "x-user-id header is required" });
  });

  it("rejects an unknown user id (401)", async () => {
    const res = await request(app).get("/v1/quotes").set("x-user-id", "X99");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "unauthenticated", message: "unknown user X99" });
  });
});

describe("authorization", () => {
  it.each([
    { name: "a specialist who is not assigned to the quote", steps: [], user: "S02", quote: "DQ-24101", status: 403 },
    { name: "the routed manager before the specialist signs off", steps: [], user: "U01", quote: "DQ-24102", status: 409 },
    { name: "a regional manager from another region", steps: [["S02", "DQ-24102"]], user: "U03", quote: "DQ-24102", status: 403 },
    { name: "the VP stepping in on a regional manager's quote", steps: [["S02", "DQ-24102"]], user: "U05", quote: "DQ-24102", status: 403 },
    { name: "the out-of-office manager on a quote routed to their backup", steps: [["S03", "DQ-24106"]], user: "U02", quote: "DQ-24106", status: 403 },
    { name: "the specialist approving again at the manager step", steps: [["S02", "DQ-24102"]], user: "S02", quote: "DQ-24102", status: 403 },
    { name: "anyone deciding on a duplicate", steps: [], user: "S02", quote: "DQ-24110", status: 409 },
    { name: "approving an already approved quote (double approval)", steps: [["S01", "DQ-24101"]], user: "S01", quote: "DQ-24101", status: 409 },
  ])("denies $name ($status) and changes nothing", async ({ steps, user, quote, status }) => {
    for (const [stepUser, stepQuote] of steps) await decide(stepUser, stepQuote).expect(201);
    const trailBefore = await auditTrail(quote);

    const res = await decide(user, quote);

    expect(res.status).toBe(status);
    expect(await auditTrail(quote)).toEqual(trailBefore);
  });
});

describe("approval flow", () => {
  it("the assigned specialist approves a specialist-only quote in one step, audited with who, why and before/after", async () => {
    const res = await decide("S01", "DQ-24101", "approve", "prices and stock confirmed");

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ quote_id: "DQ-24101", status: "approved", waiting_on: null });
    expect((await auditTrail("DQ-24101")).at(-1)).toMatchObject({
      actor: "S01",
      action: "quote_approved",
      reason: "prices and stock confirmed",
      before: { status: "pending_specialist", waiting_on: "S01" },
      after: { status: "approved", waiting_on: null },
    });
  });

  it("a manager quote needs the specialist first, then the routed approver (backup U04 applied)", async () => {
    const signedOff = await decide("S03", "DQ-24106");
    expect(signedOff.body).toMatchObject({ status: "pending_approver", waiting_on: "U04" });

    const approved = await decide("U04", "DQ-24106");
    expect(approved.body).toMatchObject({ status: "approved", waiting_on: null });
    expect((await auditTrail("DQ-24106")).slice(-2).map((e: { actor: string; action: string }) => `${e.actor} ${e.action}`)).toEqual([
      "S03 specialist_signed_off",
      "U04 quote_approved",
    ]);
  });

  it("the routed approver can reject with a reason, but not without one (400)", async () => {
    await decide("S02", "DQ-24102").expect(201);

    const blankReason = await decide("U01", "DQ-24102", "reject", "  ");
    expect(blankReason.status).toBe(400);
    expect(blankReason.body).toEqual({ error: "invalid_request", message: "reason is required" });

    const rejected = await decide("U01", "DQ-24102", "reject", "discount too high for this customer");
    expect(rejected.status).toBe(201);
    expect(rejected.body).toMatchObject({ status: "rejected", waiting_on: null });
  });
});

describe("read and stub endpoints", () => {
  it("any logged-in user can list quotes and filter them by status", async () => {
    const all = await request(app).get("/v1/quotes").set("x-user-id", "S01");
    const duplicates = await request(app).get("/v1/quotes?status=duplicate").set("x-user-id", "U05");

    expect(all.body.quotes).toHaveLength(10);
    expect(duplicates.body.quotes.map((q: { quote_id: string }) => q.quote_id)).toEqual(["DQ-24110"]);
  });

  it("editing a quote is stubbed (501)", async () => {
    const res = await request(app).patch("/v1/quotes/DQ-24101").set("x-user-id", "S01").send({ proposed_discount_pct: 5 });

    expect(res.status).toBe(501);
  });
});
