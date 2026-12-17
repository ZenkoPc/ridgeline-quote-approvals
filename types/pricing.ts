import type { ReviewFlag } from "./routing";

export interface PricedLine {
  line: number;
  part_number: string;
  quantity: number;
  list_price: number;
  unit_price: number;
  price_source: "contract" | "list";
  list_total: number;
  net_total: number;
}

export interface PricingResult {
  lines: PricedLine[];
  /** USD, rounded to 2 decimals (calculated at full precision). */
  list_total: number;
  net_total: number;
  /** Percentage, rounded to 2 decimals: 17.5 means 17.5%. */
  effective_discount_pct: number;
  flags: ReviewFlag[];
}
