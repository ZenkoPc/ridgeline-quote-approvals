/** Rows of the read-only nightly reporting DB export (data/reporting_db). */
export interface Product {
  part_number: string;
  description: string;
  category: string;
  unit: string;
  list_price: number;
  status: string;
  replaced_by: string | null;
  primary_warehouse: string;
}

export interface Customer {
  customer_id: string;
  name: string;
  region: string;
  pricing_tier: string;
}

export interface ContractPrice {
  customer_id: string;
  part_number: string;
  contract_price: number;
  valid_from: string;
  valid_to: string;
}

export type ApproverRole =
  | "quote_specialist"
  | "regional_manager"
  | "sales_operations_director"
  | "vp_sales";

export interface Approver {
  approver_id: string;
  name: string;
  role: ApproverRole;
  region: string;
  backup_approver_id: string | null;
  out_of_office_from: string | null;
  out_of_office_to: string | null;
}

export interface ReportingDb {
  products: Map<string, Product>;
  customers: Map<string, Customer>;
  contract_prices: ContractPrice[];
  approvers: Approver[];
  exported_at: string;
}
