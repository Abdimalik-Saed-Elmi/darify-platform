import type { Request, Response } from "express";
import { ServiceCashAndBankBooks } from "../../src/business/books/cash-and-bank/infrastructure/service.cash-and-bank-books";
import { CashAndBankController } from "../../src/business/books/cash-and-bank/presentation/cash-and-bank.controller";

/**
 * #205 (P3 M01; owner ruling: re-pointed IN THE SAME PR that deletes the Express handlers, so the screen check never
 * goes dark): Cash & Bank - its accounts, their Opening Balances and the Transfers - is answered by the NestJS
 * CashAndBankController, composed as CashAndBankModule composes it (its port bound to ServiceCashAndBankBooks). Each
 * export keeps the deleted Express handler's name, so neither scenario.ts nor the appended step C1 changes.
 */
const controller = new CashAndBankController(new ServiceCashAndBankBooks());

export const listAccounts = (req: Request, res: Response) => controller.listAccounts(req, res);
export const getAccountById = (req: Request, res: Response) => controller.getAccountById(req, res);
export const createAccount = (req: Request, res: Response) => controller.createAccount(req, res);
export const setAccountOpeningBalance = (req: Request, res: Response) => controller.setAccountOpeningBalance(req, res);
export const listBankDeposits = (req: Request, res: Response) => controller.listBankDeposits(req, res);
export const createBankDeposit = (req: Request, res: Response) => controller.createBankDeposit(req, res);
export const deleteBankDeposit = (req: Request, res: Response) => controller.deleteBankDeposit(req, res);
