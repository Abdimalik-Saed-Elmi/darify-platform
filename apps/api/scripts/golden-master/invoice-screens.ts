import type { Request, Response } from "express";
import { ServiceInvoiceRegister } from "../../src/business/pm/invoices/infrastructure/service.invoice-register";
import { InvoicesController } from "../../src/business/pm/invoices/presentation/invoices.controller";

/**
 * #222 (P3 M02; re-pointed IN THE SAME PR that deletes the Express handlers, as #205's): the invoice reads, cancel and
 * DELETE are answered by the NestJS InvoicesController, composed as InvoicesModule composes it. Each export keeps the
 * deleted Express handler's name, so scenario.ts does not change.
 */
const controller = new InvoicesController(new ServiceInvoiceRegister());

export const getInvoiceById = (req: Request, res: Response) => controller.getInvoiceById(req, res);
export const bulkInvoiceGeneratePreview = (req: Request, res: Response) => controller.bulkInvoiceGeneratePreview(req, res);
export const listInvoices = (req: Request, res: Response) => controller.listInvoices(req, res);
export const deleteInvoice = (req: Request, res: Response) => controller.deleteInvoice(req, res);
export const cancelInvoice = (req: Request, res: Response) => controller.cancelInvoice(req, res);
