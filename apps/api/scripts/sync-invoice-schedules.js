/**
 * Sync paid invoices → rent schedules for existing data.
 * Usage: node scripts/sync-invoice-schedules.js [companyId]
 */
require("tsconfig-paths/register");
require("ts-node/register/transpile-only");

const { syncAllInvoiceSchedules } = require("../src/services/financial/invoice.service");

async function main() {
  const companyId = process.argv[2];
  const result = await syncAllInvoiceSchedules(companyId);
  console.log("Synced invoices:", result);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
