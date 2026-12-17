/**
 * F3 EVIDENCE ONLY - never committed to extensions/. A throwaway appended step that writes money, used once to prove the
 * mechanism end to end: it raises a May 2025 rent invoice for Waberi Heights 305 (a new Invoice, a new journal entry),
 * records the answer and the books after it. Registered as { dir: "99-f3-demo", files: ["invoice.json", "books-after.json"] }.
 */
import type { ExtensionContext, ExtensionOutput } from "./index";
import { invoiceHandlers } from "../handlers/invoices";

export async function run(ctx: ExtensionContext): Promise<ExtensionOutput[]> {
  const invoices = await invoiceHandlers();
  const unit = await ctx.db.unit.findFirstOrThrow({ where: { companyId: ctx.company.id, unitNumber: "305", building: { name: "Waberi Heights" } } });
  const lease = await ctx.db.lease.findFirstOrThrow({ where: { companyId: ctx.company.id, unitId: unit.id, isDeleted: false } });
  const tenant = await ctx.db.leaseTenant.findFirstOrThrow({ where: { leaseId: lease.id } });
  const body = {
    tenantId: tenant.tenantId,
    unitId: unit.id,
    leaseId: lease.id,
    includeRent: true,
    rentAmount: 550,
    includeSecurityDeposit: false,
    rentPeriod: "MONTHLY",
    dueDate: "2025-05-05",
    periodStartDate: "2025-05-01",
    periodEndDate: "2025-05-31",
    notes: "F3 demo step: May rent",
  };
  const created = ctx.ok(await ctx.call(invoices.createInvoice, { body }), "F3 demo invoice");
  return [
    { file: "invoice.json", endpoint: "POST /api/v1/admin/financial/invoices", screen: "New Invoice (F3 demo step)", value: { request: body, response: created } },
    { file: "books-after.json", endpoint: "(the books after the step)", screen: "Accounting", value: await ctx.booksAfter() },
  ];
}
