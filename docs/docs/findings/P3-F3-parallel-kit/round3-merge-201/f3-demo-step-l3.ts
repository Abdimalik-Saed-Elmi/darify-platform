/**
 * F3 EVIDENCE ONLY (review L3) - never committed. The demo step, plus a HARD DELETE of the core scenario's first Invoice
 * (MongoDB arm only, by raw command), so R1 creation ordinals computed after the step would shift every core Invoice label.
 * Otherwise as f3-demo-step.ts: it raises a May 2025 rent invoice for Waberi Heights 305 (a new Invoice, a new journal entry),
 * records the answer and the books after it. Registered as { dir: "99-f3-demo", files: ["invoice.json", "books-after.json"] }.
 */
import type { ExtensionContext, ExtensionOutput } from "./index";
import { invoiceHandlers } from "../handlers/invoices";

export async function run(ctx: ExtensionContext): Promise<ExtensionOutput[]> {
  const invoices = await invoiceHandlers();
  const first = await ctx.db.invoice.findFirstOrThrow({ orderBy: { id: "asc" } });
  await (ctx.db as unknown as { $runCommandRaw: (c: object) => Promise<unknown> }).$runCommandRaw({ delete: "Invoice", deletes: [{ q: { _id: { $oid: first.id } }, limit: 1 }] });
  if (await ctx.db.invoice.findUnique({ where: { id: first.id } })) throw new Error("F3 L3 demo: the hard delete did not happen");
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
