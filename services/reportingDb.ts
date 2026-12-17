import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import type { Approver, ApproverRole, ContractPrice, Customer, Product, ReportingDb } from "../types/reporting";

// Read-only access to the nightly reporting DB export. Nothing in this service writes back.

type CsvRow = Record<string, string>;

function readCsv(dir: string, file: string): CsvRow[] {
  return parse<CsvRow>(readFileSync(path.join(dir, file), "utf8"), { columns: true, skip_empty_lines: true });
}

const orNull = (value: string): string | null => (value === "" ? null : value);

export function loadReportingDb(dir = path.resolve("data", "reporting_db")): ReportingDb {
  const products = readCsv(dir, "products.csv").map(
    (row): Product => ({
      part_number: row.part_number,
      description: row.description,
      category: row.category,
      unit: row.unit,
      list_price: Number(row.list_price),
      status: row.status,
      replaced_by: orNull(row.replaced_by),
      primary_warehouse: row.primary_warehouse,
    }),
  );

  const customers = readCsv(dir, "customers.csv").map(
    (row): Customer => ({
      customer_id: row.customer_id,
      name: row.name,
      region: row.region,
      pricing_tier: row.pricing_tier,
    }),
  );

  const contractPrices = readCsv(dir, "contract_prices.csv").map(
    (row): ContractPrice => ({
      customer_id: row.customer_id,
      part_number: row.part_number,
      contract_price: Number(row.contract_price),
      valid_from: row.valid_from,
      valid_to: row.valid_to,
    }),
  );

  const approvers = readCsv(dir, "approvers.csv").map(
    (row): Approver => ({
      approver_id: row.approver_id,
      name: row.name,
      role: row.role as ApproverRole,
      region: row.region,
      backup_approver_id: orNull(row.backup_approver_id),
      out_of_office_from: orNull(row.out_of_office_from),
      out_of_office_to: orNull(row.out_of_office_to),
    }),
  );

  const metadata = JSON.parse(readFileSync(path.join(dir, "export_metadata.json"), "utf8")) as { exported_at: string };

  return {
    products: new Map(products.map((p) => [p.part_number, p])),
    customers: new Map(customers.map((c) => [c.customer_id, c])),
    contract_prices: contractPrices,
    approvers,
    exported_at: metadata.exported_at,
  };
}
