import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import { COMPANY_BOOK } from "@/services/books/books.service";
import { cashAndBankAccountVisible } from "@/services/books/book-access";
import { postCashAndBankOpening, postTransfer, undoTransfer } from "@/services/books/event-postings.service";
import { postOpeningBalance, withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { hasDuplicateCompanyCode, withOptionalCode } from "@/utils/validators";
import type { AccessMode } from "@/areas/platform/entitlements/current-use";
import type {
  AccountCreate,
  AccountOpening,
  AccountUpdate,
  CashAndBankBooks,
  PaymentMethodCreate,
  PaymentMethodUpdate,
  Row,
  TransferCreate,
} from "../application/cash-and-bank-books";

type TransferRow = Parameters<typeof undoTransfer>[1]["transfer"];

/**
 * THE CASH & BANK CORE ON THE BOOKS' OWN SERVICES (issue #205, P3 M01). Each method is the Prisma call or the
 * transaction the Express handler made, moved here unchanged (AccountController.ts, PaymentMethodController.ts,
 * BankDepositController.ts at the pinned ref): same filters, same order, same services. The money is the posting
 * services' alone - withCashAndBankTransaction (REPEATABLE READ and its retry on PostgreSQL, F2), postOpeningBalance,
 * postCashAndBankOpening, postTransfer and undoTransfer - and none of them is changed.
 */
@Injectable()
export class ServiceCashAndBankBooks implements CashAndBankBooks {
  // ---------------------------------------------------------------------------------------------- accounts
  async listAccounts(companyId: string, includeInactive: boolean): Promise<Row[]> {
    return prisma.account.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...COMPANY_BOOK, // brief 9 AS (R6-E-1): never an association's money Account
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }) as unknown as Promise<Row[]>;
  }

  async accountWithMovements(companyId: string, accountId: string): Promise<Row | null> {
    return prisma.account.findFirst({
      where: { id: accountId, companyId, isDeleted: false },
      include: {
        transactions: {
          orderBy: { createdAt: "desc" },
          take: 50,
        },
      },
    }) as unknown as Promise<Row | null>;
  }

  async accountVisible(companyId: string, accountId: string, mode: AccessMode): Promise<boolean> {
    return cashAndBankAccountVisible(companyId, accountId, mode);
  }

  async liveAccount(companyId: string, accountId: string): Promise<(Row & { name: string; balance: number }) | null> {
    return prisma.account.findFirst({
      where: { id: accountId, companyId, isDeleted: false },
    }) as unknown as Promise<(Row & { name: string; balance: number }) | null>;
  }

  async accountBookRef(companyId: string, accountId: string): Promise<string | null> {
    const book = await prisma.account.findFirst({
      where: { id: accountId, companyId },
      select: { bookRef: true },
    });
    return book?.bookRef ?? null;
  }

  async codeTaken(companyId: string, code: string | undefined | null, excludeId?: string): Promise<boolean> {
    return hasDuplicateCompanyCode(prisma.account, companyId, code, excludeId);
  }

  async openAccount(companyId: string, input: AccountCreate, recordedById: string | undefined): Promise<Row> {
    const { openingBalance, openingDate, ...details } = input;
    const data = withOptionalCode(details);
    // The account starts from its Opening Balance: the first line of its statement.
    return withCashAndBankTransaction(async (tx) => {
      const account = await tx.account.create({
        data: { companyId, ...data },
      });
      const opened = await postOpeningBalance(tx, {
        companyId,
        accountId: account.id,
        openingBalance,
        openingDate,
      });
      // Its own Ledger Account, and the Opening Balance into the books when on/after the Books Start Date.
      await postCashAndBankOpening(tx, {
        companyId,
        accountId: account.id,
        accountName: account.name,
        amount: opened.balance,
        openingDate,
        recordedById,
      });
      return tx.account.findUniqueOrThrow({ where: { id: account.id } });
    }) as unknown as Promise<Row>;
  }

  async editAccount(accountId: string, data: AccountUpdate): Promise<Row> {
    return prisma.account.update({
      where: { id: accountId },
      data: withOptionalCode(data),
    }) as unknown as Promise<Row>;
  }

  async setOpeningBalance(companyId: string, accountId: string, input: AccountOpening, recordedById: string | undefined): Promise<Row> {
    return withCashAndBankTransaction(async (tx) => {
      const before = await tx.account.findUniqueOrThrow({ where: { id: accountId } });
      const opened = await postOpeningBalance(tx, {
        companyId,
        accountId,
        openingBalance: input.openingBalance,
        openingDate: input.openingDate,
      });
      await postCashAndBankOpening(tx, {
        companyId,
        accountId,
        accountName: before.name,
        amount: opened.balance - before.balance,
        openingDate: input.openingDate,
        recordedById,
      });
      return tx.account.findUniqueOrThrow({ where: { id: accountId } });
    }) as unknown as Promise<Row>;
  }

  async retireAccount(accountId: string): Promise<void> {
    await prisma.account.update({
      where: { id: accountId },
      data: { isDeleted: true, isActive: false },
    });
  }

  // ---------------------------------------------------------------------------------------------- payment methods
  async listPaymentMethods(companyId: string, includeInactive: boolean): Promise<Row[]> {
    return prisma.paymentMethod.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: { name: "asc" },
    }) as unknown as Promise<Row[]>;
  }

  async livePaymentMethod(companyId: string, methodId: string): Promise<Row | null> {
    return prisma.paymentMethod.findFirst({
      where: { id: methodId, companyId, isDeleted: false },
    }) as unknown as Promise<Row | null>;
  }

  async createPaymentMethod(companyId: string, data: PaymentMethodCreate): Promise<Row> {
    return prisma.paymentMethod.create({
      data: { companyId, ...data },
    }) as unknown as Promise<Row>;
  }

  async updatePaymentMethod(methodId: string, data: PaymentMethodUpdate): Promise<Row> {
    return prisma.paymentMethod.update({
      where: { id: methodId },
      data,
    }) as unknown as Promise<Row>;
  }

  async retirePaymentMethod(methodId: string): Promise<void> {
    await prisma.paymentMethod.update({
      where: { id: methodId },
      data: { isDeleted: true, isActive: false },
    });
  }

  // ---------------------------------------------------------------------------------------------- Transfers
  async listTransfers(companyId: string): Promise<Row[]> {
    return prisma.bankDeposit.findMany({
      where: { companyId, isDeleted: false },
      orderBy: { depositedAt: "desc" },
      include: {
        fromAccount: { select: { id: true, name: true } },
        toAccount: { select: { id: true, name: true } },
      },
    }) as unknown as Promise<Row[]>;
  }

  async transferAccount(companyId: string, accountId: string): Promise<Row | null> {
    return prisma.account.findFirst({
      where: { id: accountId, companyId, isDeleted: false, isActive: true, ...COMPANY_BOOK }, // brief 9 AS (R6-E-1): never an association's money Account
    }) as unknown as Promise<Row | null>;
  }

  async recordTransfer(companyId: string, body: TransferCreate, recordedById: string | undefined): Promise<Row> {
    return withCashAndBankTransaction(async (tx) => {
      const transfer = await tx.bankDeposit.create({
        data: {
          companyId,
          amount: body.amount,
          depositedAt: body.depositedAt,
          fromAccountId: body.fromAccountId,
          toAccountId: body.toAccountId,
          referenceNumber: body.referenceNumber,
          notes: body.notes,
        },
        include: {
          fromAccount: { select: { id: true, name: true } },
          toAccount: { select: { id: true, name: true } },
        },
      });

      // Both Cash & Bank Accounts move and the Journal Entry posts, together.
      await postTransfer(tx, {
        companyId,
        transfer,
        recordedById,
      });

      return transfer;
    }) as unknown as Promise<Row>;
  }

  async liveTransfer(companyId: string, depositId: string): Promise<Row | null> {
    return prisma.bankDeposit.findFirst({
      where: { id: depositId, companyId, isDeleted: false },
    }) as unknown as Promise<Row | null>;
  }

  async undoTransfer(companyId: string, transfer: Row, recordedById: string | undefined): Promise<boolean> {
    // Retire it, then reverse both Cash & Bank Accounts and the Journal Entry; false when another request already
    // retired it (#211), with nothing written.
    return withCashAndBankTransaction((tx) =>
      undoTransfer(tx, {
        companyId,
        transfer: transfer as unknown as TransferRow,
        recordedById,
      }),
    );
  }
}
