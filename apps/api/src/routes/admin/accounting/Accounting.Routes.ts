import { Router } from "express";
import {
  postFixPaymentSplit,
  postSystemStartChange,
  postBooksCatchUp,
  postConfirmOpeningBalances,
  postReopenOpeningBalances,
  patchLedgerAccount,
  postLedgerAccount,
  postManualJournal,
  postReverseManualJournal,
  putBooksSettings,
  putLedgerAccountOpening,
} from "@/controller/admin/accounting/AccountingController";

/**
 * The books. Mounted on the admin router only: Building Managers have no
 * access to accounting.
 *
 * ADR-060: every read of /accounting is NestJS's (src/business/books/accounting), served by the gateway ahead of this
 * router. The saves stay here.
 */
const AccountingRoute = Router({ mergeParams: true });

AccountingRoute.put("/settings", putBooksSettings);
AccountingRoute.post("/catch-up", postBooksCatchUp);
AccountingRoute.post("/system-start/change", postSystemStartChange);
AccountingRoute.post("/payments/:paymentId/split", postFixPaymentSplit);
AccountingRoute.post("/ledger-accounts", postLedgerAccount);
AccountingRoute.patch("/ledger-accounts/:ledgerAccountId", patchLedgerAccount);
AccountingRoute.put("/ledger-accounts/:ledgerAccountId/opening", putLedgerAccountOpening);
AccountingRoute.post("/manual-journals", postManualJournal);
AccountingRoute.post("/manual-journals/:entryId/reverse", postReverseManualJournal);
AccountingRoute.post("/opening-balances/confirm", postConfirmOpeningBalances);
AccountingRoute.post("/opening-balances/reopen", postReopenOpeningBalances);

export default AccountingRoute;
