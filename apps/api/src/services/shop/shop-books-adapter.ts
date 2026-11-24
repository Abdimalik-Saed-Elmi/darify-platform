import type { Prisma } from "@prisma/client";
import { toCents } from "@/services/books/journal-rules";
import {
  CATCH_UP_SEQUENCE,
  registerCatchUpProvider,
  type CatchUpCandidate,
} from "@/services/books/ports/catch-up-port";
import { registerSourceDescriber, sourceKey, type SourceDescription, type SourceRef } from "@/services/books/ports/source-port";
import { registerShopSubledger, type ShopSubledger } from "@/services/books/ports/subledger-port";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { planShopAccountPaymentJournal } from "@/services/books/stock-posting-plans";
import { registerDrawRepost } from "@/services/stock/stock-postings.service";
import { repostShopSalesAfterBatchCost, salePosting } from "./shop-postings.service";

/**
 * What the shop area tells the books (P2-1 slice 1): the Shop Account
 * balances and which sales and payments are waiting for a Journal Entry.
 * Every read here was a read the books made themselves before the inversion,
 * moved line for line.
 */

type Db = Prisma.TransactionClient;

const onOrAfter = (date: Date | null | undefined, start: Date) => !!date && date.getTime() >= start.getTime();

export const shopSubledger: ShopSubledger = {
  async accountBalances(db, companyId, before) {
    const sales = await db.posSale.findMany({
      where: {
        companyId,
        isDeleted: false,
        amountOwed: { gt: 0 },
        ...(before ? { soldAt: { lt: before } } : {}),
      },
      select: { tenantId: true, amountOwed: true, status: true },
    });
    const payments = await db.posTenantPayment.findMany({
      where: { companyId, isDeleted: false, ...(before ? { paidAt: { lt: before } } : {}) },
      select: { tenantId: true, amount: true },
    });
    const cents = new Map<string, number>();
    for (const s of sales) {
      if (s.status === "VOIDED") continue;
      cents.set(s.tenantId, (cents.get(s.tenantId) ?? 0) + toCents(s.amountOwed));
    }
    for (const p of payments) cents.set(p.tenantId, (cents.get(p.tenantId) ?? 0) - toCents(p.amount));
    return new Map([...cents].filter(([, v]) => v !== 0).map(([k, v]) => [k, v / 100]));
  },
};

/** Shop sales (not voided) and Shop Account payments waiting for their entry, planned from the record now. */
async function listWaitingShop(db: Db, companyId: string, start: Date): Promise<CatchUpCandidate[]> {
  const out: CatchUpCandidate[] = [];
  for (const sale of await db.posSale.findMany({ where: { companyId, isDeleted: false } })) {
    if (sale.status === "VOIDED" || !onOrAfter(sale.soldAt, start)) continue;
    const p = await salePosting(db, companyId, sale.id);
    if (p) out.push({ kind: "SHOP", ...p });
  }
  for (const p of await db.posTenantPayment.findMany({ where: { companyId, isDeleted: false } })) {
    out.push({
      kind: "SHOP",
      date: p.paidAt,
      source: { type: JOURNAL_SOURCE.SHOP_ACCOUNT_PAYMENT, id: p.id },
      memo: "Shop Account payment",
      createdById: p.recordedById ?? null,
      lines: planShopAccountPaymentJournal(p),
    });
  }
  return out;
}

/** A Shop Account payment's Tenant, for the accounting screens' "View" link (P2-1 slice 7a). */
async function describeShopSources(db: Db, refs: SourceRef[]): Promise<Map<string, SourceDescription>> {
  const shopPaymentIds = refs.map((r) => r.id);
  const shopPayments = shopPaymentIds.length
    ? await db.posTenantPayment.findMany({ where: { id: { in: shopPaymentIds } }, select: { id: true, tenantId: true } })
    : [];
  const tenantOf = new Map(shopPayments.map((p) => [p.id, p.tenantId] as [string, string]));
  const out = new Map<string, SourceDescription>();
  for (const ref of refs) {
    const tenantId = tenantOf.get(ref.id);
    if (tenantId) out.set(sourceKey(ref), { parentId: tenantId });
  }
  return out;
}

/** Plug the shop area into the books' ports. Idempotent. */
export function registerShopBooksPorts(): void {
  registerShopSubledger(shopSubledger);
  registerSourceDescriber({ area: "shop", types: [JOURNAL_SOURCE.SHOP_ACCOUNT_PAYMENT], describe: describeShopSources });
  registerCatchUpProvider({ area: "shop", kinds: ["SHOP"], sequence: CATCH_UP_SEQUENCE.SHOP_SALES, listWaiting: listWaitingShop });
  registerDrawRepost("SHOP_SALE_LINE", repostShopSalesAfterBatchCost);
}
