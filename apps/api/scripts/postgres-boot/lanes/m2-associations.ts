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
import associationStatementRoutes from "@/routes/admin/association/AssociationStatement.Routes";
import associationRoutes from "@/routes/admin/association/Association.Routes";
import assocLevyRoutes from "@/routes/admin/assoc/Levy.Routes";
import levyPaymentRoutes from "@/routes/admin/assoc/LevyPayment.Routes";
import globalEntitlementRoutes from "@/routes/global/entitlementRoutes";
import { CashAndBankController } from "@/business/books/cash-and-bank/presentation/cash-and-bank.controller";
import { ServiceCashAndBankBooks } from "@/business/books/cash-and-bank/infrastructure/service.cash-and-bank-books";

// #205: the Cash & Bank Account create is NestJS's; the lane calls it as its module composes it.
const cashAndBank = new CashAndBankController(new ServiceCashAndBankBooks());
const createCashAndBankAccount = (req: import("express").Request, res: import("express").Response) => cashAndBank.createAccount(req, res);

export function mount(app: Express, lane: string): void {
  /*
   * M2 worker `m2-associations`: the 16 read routes of admin/associations and admin/assoc.
   *
   * The four application routers are mounted WHOLE, not as a subset: between them they register
   * exactly these 16 GETs and no other GET, so the coverage claim is meetable with the
   * application's own routers. Their write routes are therefore mounted too. The comparator issues
   * GETs only; the lane's seed (scripts/m2/seed-associations.mjs) is the only caller of the writes,
   * and only against the lane's own source copy, never against a compared database.
   *
   * The admin router's own middleware, in src/routes/admin/index.ts:100-104's order:
   * (authenticate - harness, as in every lane), requireWritableCompany, authorize(ADMIN). Then the
   * four mounts in admin/index.ts's own order (lines 162, 185, 230, 232). The order is load-bearing
   * because three of them share the "/associations" prefix.
   */
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/associations", associationStatementRoutes);
  admin.use("/associations", associationRoutes);
  admin.use("/assoc", assocLevyRoutes);
  admin.use("/associations/:associationId", levyPaymentRoutes);
  app.use("/api/v1/admin", admin);
  /*
   * THE SEED MOUNT, and only the seed's. `m2-associations-seed` is served ONLY by retake-
   * associations.sh's `seed` step, against the lane's own SOURCE COPY, never against a compared
   * database: the source holds the Company's `assoc` Entitlement as `suspended`, and the only
   * HTTP path the application has for changing an Entitlement is platform staff's
   * /global/entitlements (routes/global/entitlementRoutes.ts), behind GLOBAL_ADMIN
   * (routes/global/index.ts). Mounted with that role check, at that path, together with the one
   * Cash & Bank write the association's own money account needs. The compared harness
   * (`m2-associations`) does not mount it, so its route table is the 16 GETs and nothing else.
   */
  if (lane === "m2-associations-seed") {
    const global = Router();
    global.use(authorize(UserRole.GLOBAL_ADMIN));
    global.use("/entitlements", globalEntitlementRoutes);
    app.use("/api/v1/global", global);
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
