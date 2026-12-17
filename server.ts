import { existsSync } from "node:fs";
import { createApp } from "./app";
import { createAuditLog } from "./services/audit";
import { nowIso } from "./services/clock";
import { createQuoteStore } from "./services/quoteStore";
import { loadReportingDb } from "./services/reportingDb";

if (existsSync(".env")) process.loadEnvFile(".env");

const port = Number(process.env.PORT ?? 3000);

createApp({ db: loadReportingDb(), quotes: createQuoteStore(), audit: createAuditLog() }).listen(port, () => {
  console.log(`Ridgeline quote approvals API on http://localhost:${port}/v1 (business clock fixed at ${nowIso()})`);
});
