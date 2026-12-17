import type { DraftQuote } from "../types/draft";
import type { PricedLine, PricingResult } from "../types/pricing";
import type { Product, ReportingDb } from "../types/reporting";
import type { ApprovalRules, ReviewFlag } from "../types/routing";
import { hoursSince, today } from "./clock";

export const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/** Rules 3 and 4: a contract price valid today wins; an expired one falls back to list price and is flagged. */
function unitPrice(db: ReportingDb, customerId: string, product: Product) {
  const day = today();
  const contracts = db.contract_prices.filter(
    (c) => c.customer_id === customerId && c.part_number === product.part_number,
  );
  const valid = contracts.find((c) => c.valid_from <= day && day <= c.valid_to);
  if (valid) return { unit_price: valid.contract_price, price_source: "contract" as const, flag: null };

  const expired = contracts.find((c) => c.valid_to < day);
  return {
    unit_price: product.list_price,
    price_source: "list" as const,
    flag: expired ? `contract price expired on ${expired.valid_to}, list price used` : null,
  };
}

/**
 * Prices every line, applies the proposed discount on top (rule 5) and computes the
 * effective discount against list price (rule 6). Totals are summed at full precision
 * and rounded to 2 decimals only at the end.
 */
export function priceDraft(draft: DraftQuote, db: ReportingDb, rules: ApprovalRules): PricingResult {
  const flags: ReviewFlag[] = [];
  const lines: PricedLine[] = [];
  const discount = draft.proposed_discount_pct / 100;

  for (const line of draft.lines) {
    const product = db.products.get(line.part_number);
    if (!product) {
      flags.push({ line: line.line, reason: `part ${line.part_number} not found in reporting database, left out of totals` });
      continue;
    }
    if (product.status !== "active") {
      const replacement = product.replaced_by ? ` (replaced by ${product.replaced_by})` : "";
      flags.push({ line: line.line, reason: `part ${line.part_number} is ${product.status}${replacement}, left out of totals` });
      continue;
    }

    const price = unitPrice(db, draft.customer_id, product);
    if (price.flag) flags.push({ line: line.line, reason: price.flag });

    lines.push({
      line: line.line,
      part_number: line.part_number,
      quantity: line.quantity,
      list_price: product.list_price,
      unit_price: price.unit_price,
      price_source: price.price_source,
      list_total: product.list_price * line.quantity,
      net_total: price.unit_price * line.quantity * (1 - discount),
    });
  }

  // Rule 10: prices from an old export must be confirmed by the specialist.
  const exportAge = hoursSince(db.exported_at);
  if (exportAge > rules.stale_reporting_export_hours) {
    flags.push({ line: null, reason: `reporting database export is ${exportAge.toFixed(1)}h old, prices must be confirmed` });
  }

  const listTotal = lines.reduce((sum, l) => sum + l.list_total, 0);
  const netTotal = lines.reduce((sum, l) => sum + l.net_total, 0);

  return {
    lines,
    list_total: round2(listTotal),
    net_total: round2(netTotal),
    effective_discount_pct: listTotal === 0 ? 0 : round2((1 - netTotal / listTotal) * 100),
    flags,
  };
}
