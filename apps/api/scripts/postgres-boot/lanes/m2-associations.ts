/*
 * THE HARNESS LANES `m2-associations` AND `m2-associations-seed` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { authorize } from "@/middlewares/auth";
import { CashAndBankController } from "@/business/books/cash-and-bank/presentation/cash-and-bank.controller";
import { ServiceCashAndBankBooks } from "@/business/books/cash-and-bank/infrastructure/service.cash-and-bank-books";

// #205: the Cash & Bank Account create is NestJS's; the lane calls it as its module composes it.
const cashAndBank = new CashAndBankController(new ServiceCashAndBankBooks());
const createCashAndBankAccount = (req: import("express").Request, res: import("express").Response) => cashAndBank.createAccount(req, res);

/** ADR-060: served by NestJS (src/routes/nest/binders/associations.ts); the Building's periods by business-doors.ts (#110). */
export const ported = [
  "GET /api/v1/admin/associations/buildings/:buildingId/attachments",
  "GET /api/v1/admin/associations/:associationId/owners/:personId/statement",
  "GET /api/v1/admin/associations/:associationId/statement",
  "GET /api/v1/admin/associations/:associationId/reconciliations",
  "GET /api/v1/admin/associations/:associationId/reconciliations/unresolved",
  "GET /api/v1/admin/associations",
  "GET /api/v1/admin/associations/:associationId/building-attachments",
  "GET /api/v1/admin/associations/:associationId",
  "GET /api/v1/admin/associations/:associationId/period-owners",
  "GET /api/v1/admin/assoc/associations/:associationId/budgets",
  "GET /api/v1/admin/assoc/associations/:associationId/levies",
  "GET /api/v1/admin/assoc/associations/:associationId/levy-exclusions",
  "GET /api/v1/admin/assoc/associations/:associationId/levies/:levyId/notice",
  "GET /api/v1/admin/associations/:associationId/levy-payments",
  "GET /api/v1/admin/associations/:associationId/levy-payments/:levyPaymentId/receipt",
  "GET /api/v1/admin/associations/:associationId/arrears",
] as const;

/**
 * M2 worker `m2-associations`: the 16 read routes of admin/associations and admin/assoc. NestJS serves every one of them
 * now; see `ported`. Nothing is left for the harness to mount but the seed's own routes.
 */
export function mount(app: Express, lane: string): void {
  /*
   * THE SEED MOUNT, and only the seed's. `m2-associations-seed` is served ONLY by retake-
   * associations.sh's `seed` step, against the lane's own SOURCE COPY, never against a compared
   * database: the source holds the Company's `assoc` Entitlement as `suspended`, and the only
   * HTTP path the application has for changing an Entitlement is platform staff's
   * /global/entitlements, behind GLOBAL_ADMIN, which NestJS serves (src/platform/entitlements).
   * Mounted here is the one
   * Cash & Bank write the association's own money account needs. The compared harness
   * (`m2-associations`) does not mount it, so its route table is the 16 GETs and nothing else.
   */
  if (lane === "m2-associations-seed") {
    // ADR-060: /global/entitlements is served by NestJS, in this lane as in every other (serve-aggregate.ts).
    // The association banks into an account of its own (association-accounts.ts refuses one that
    // already holds Company money), and an account is made on the Cash & Bank screen's own route:
    // Financial.Routes.ts:137, `POST /financial/accounts`, under the same admin middleware.
    const seedAdmin = Router();
    seedAdmin.use(requireWritableCompany);
    seedAdmin.use(authorize(UserRole.ADMIN));
    seedAdmin.post("/financial/accounts", createCashAndBankAccount);
    app.use("/api/v1/admin", seedAdmin);
  }
  return;
}
