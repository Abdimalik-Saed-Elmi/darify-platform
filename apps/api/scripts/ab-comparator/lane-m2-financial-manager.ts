/*
 * M2 lane `m2-financial-manager` - PORTED ONTO MAIN BY TICKET 66 from
 * origin/m2-financial-manager-retake-0818 (d76831b1), scripts/ab-comparator/lanes.ts lines 39-42
 * (its model-set and money-pointer requires) and 463-849 (the lane's comment block and its `Lane`
 * object), UNCHANGED except `const m2FinancialManager` -> `export const`. Main keeps each lane in its
 * own lane-*.ts file. Rules: rules-financial-manager.ts, byte-for-byte from that branch.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { FINANCIAL_MANAGER_RULES } from "./rules-financial-manager";

const id = (v: unknown) => String(v);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const FINANCIAL_MANAGER_SET = require("../m2/model-set-financial-manager.json") as { models: string[] };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const FINANCIAL_MANAGER_MONEY = (require("../m2/money-pointers-financial-manager.json") as { pointers: Record<string, string> }).pointers;

// =============================================================================================
// m2-financial-manager - THE MONEY LANE SEEN THROUGH THE MANAGER'S SCOPE.
//
// One group, 28 read routes: `manager/financial` (apps/api/scripts/m2/route-inventory.json). Every
// one is a GET; the 35 write routes inside the same `financialRoutes` router are mounted as the
// application mounts them and are never requested.
//
// WHY THIS LANE IS THE HARDER HALF, in one sentence each:
//
//   1. IT IS MONEY. 78 of the schema's 169 ruled Floats land in this lane's 40 tables, every one
//      with a verdict in docs/scripts/money-verdicts/verdicts.json and every one carried at SCALE 1
//      (ticket 34 has not run, the minor-unit columns do not exist, and scaling into a `Float`
//      column would be an undeclared scale change that reddens every money comparison by
//      construction). Money is compared with `===`, never within an epsilon, and its POINTERS are
//      DERIVED from the response bodies rather than hand-typed - see MONEY_POINTERS below.
//
//   2. THE SCOPE IS A ROW SET, NOT A COLUMN. `requireManagerScope` reads `req.user.buildingIds`,
//      which the real `authenticate` hydrates from StaffAssignment, and refuses with 403
//      MANAGER_NO_BUILDING when it is empty. Every id in that set differs between the two sides, so
//      the plan declares its principal in MONGODB ids and run.ts resolves it per side. Without
//      that, EVERY ROUTE HERE ANSWERS 200 WITH AN EMPTY LIST ON BOTH SIDES, compares identical, and
//      proves nothing - and on a money group an empty invoice list is indistinguishable from a
//      company that has not billed anybody.
//
//   3. SO THE PLAN IS BUILT TO MAKE THE SCOPE VISIBLE. Both managers are in it: hassan holds TWO of
//      the company's four buildings and sahra holds ONE, and a FOURTH BUILDING IS ASSIGNED TO
//      NOBODY and carries one invoice of its own. A scope filter that translated differently would
//      have to be wrong twice in the same way, and in a way that also admits the unassigned
//      building's invoice, to hide here. The per-building invoice counts are read off the fixture
//      itself: 41 + 23 for hassan, 28 for sahra, 1 for nobody.
//
// THE DECLARED CAP, because it is a choice and not a measurement. The list routes compare EVERY row
// the scope admits. The single-record routes (`/invoices/:invoiceId` and the rest) are driven from
// the manager's own rows but capped at SINGLE_RECORD_CAP per route per manager, taken as the first
// rows by `_id` ascending - deterministic, from the data, and declared here because four workers
// share four logical cores and 93 invoices x 2 single-record routes x 2 managers x 2 sides is 744
// HTTP round trips for a fact the list reads already carry. Every ROUTE is still compared, which is
// what the coverage claim is about.
// =============================================================================================
const SINGLE_RECORD_CAP = 6;

export const m2FinancialManager: Lane = {
  name: "m2-financial-manager",
  fixtureModels: FINANCIAL_MANAGER_SET.models as readonly string[],
  // Phase 0's own tables and the gateway table carry a `@@map`, so their MongoDB collection name is
  // not their model name. Taken from the generated MongoDB client's own `dbName`, never typed twice:
  // a count taken under the wrong name reads 0 and fails the starting-point assertion with a number
  // that was never about the data.
  mongoCollections: {
    PmBuildingAttachment: "pm_building_attachments",
    RentalUnit: "pm_rental_units",
    RentalProfile: "pm_rental_profiles",
    WaafiPayTransaction: "waafipay_transactions",
  },
  rules: FINANCIAL_MANAGER_RULES,
  /*
   * DERIVED FROM RESPONSE BODIES (scripts/m2/money-pointers-financial-manager.json), which is the
   * second improvement taken from the unmerged `m2-core-admin` branch. A hand-written map cannot be
   * trusted for this because the pointer depends on every handler's `include`: that lane's plant
   * changed one `lease.rent_amount` and reddened FOUR pointers, only ONE of which was money-tagged.
   */
  moneyPointers: FINANCIAL_MANAGER_MONEY,
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const F = "/api/v1/manager/financial";
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const accounts = await ctx.db.collection("Account").find({}).sort({ _id: 1 }).toArray();
    const invoices = await ctx.db.collection("Invoice").find({}).sort({ _id: 1 }).toArray();
    const payments = await ctx.db.collection("FinancialPayment").find({}).sort({ _id: 1 }).toArray();
    const ownerInvoices = await ctx.db.collection("OwnerInvoice").find({}).sort({ _id: 1 }).toArray();
    const ownerInvoicePayments = await ctx.db.collection("OwnerInvoicePayment").find({}).sort({ _id: 1 }).toArray();
    const tenants = await ctx.db.collection("Tenant").find({}).sort({ _id: 1 }).toArray();
    const unitById = new Map(ctx.units.map((u) => [id(u._id), u]));

    const managers = users.filter((u) => u.role === "MANAGER" && !u.isDeleted);
    const owners = users.filter((u) => u.role === "PROPERTY_OWNER" && !u.isDeleted);
    const ownerInvoiceMonths = [...new Set(ownerInvoices.map((o) => String(o.periodKey)))].sort();

    for (const m of managers) {
      const mine = assignments
        .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
        .map((a) => id(a.buildingId));
      const as: Principal = { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine };
      const who = String(m.email);
      const mineSet = new Set(mine);
      const firstBuilding = mine[0];
      // The manager's OWN rows, which is what makes a non-empty body on both sides provable.
      const myInvoices = invoices.filter((i) => i.buildingId && mineSet.has(id(i.buildingId)) && !i.isDeleted);
      const myPayments = payments.filter((p) => {
        const u = p.unitId ? unitById.get(id(p.unitId)) : undefined;
        return u && u.buildingId && mineSet.has(id(u.buildingId)) && !p.isDeleted;
      });
      const myTenants = tenants.filter((t) => !t.isDeleted);
      const scope = `${mine.length} assigned building(s), ${myInvoices.length} invoice(s), ${myPayments.length} payment(s)`;

      // ---- the four list reads whose answer IS the scope ------------------------------------
      out.push({
        route: `${F}/invoices`,
        name: `manager ${who}: his invoices`,
        template: `${F}/invoices`,
        reason: `THE SCOPE READ, AND THE MONEY ONE. ${who} has ${scope} of the company's ${invoices.length} invoices. A non-empty body on BOTH sides is asserted before an identical verdict is believed, because an empty list here compares identical and proves nothing.`,
        as,
      });
      out.push({
        route: `${F}/invoices`,
        name: `manager ${who}: his invoices, page 1 limit 5`,
        template: `${F}/invoices?page=1&limit=5`,
        reason: "Paging sits directly on top of the scope filter, and `skip`/`take` are translated by the database.",
        as,
      });
      out.push({
        route: `${F}/invoices`,
        name: `manager ${who}: his invoices, page 2 limit 5`,
        template: `${F}/invoices?page=2&limit=5`,
        reason:
          "PAGE 2 ON PURPOSE. Where a handler's `orderBy` is not a total order, `skip`/`take` make page 2 a different page on the two engines even when page 1 agrees. This route orders by a non-id column, so page 2 is included to SHOW that rather than assume it. The paged x id-ordered intersection is reported by scripts/m2/find-id-ordered-reads.mjs.",
        as,
      });
      if (firstBuilding)
        out.push({
          route: `${F}/invoices`,
          name: `manager ${who}: his invoices narrowed to one of his own buildings`,
          template: `${F}/invoices?buildingId={Building:${firstBuilding}}`,
          reason: "`applyManagerBuildingId` narrows an assigned building to itself and REFUSES one that is not assigned. The refusal is exercised below; this is the admitted half.",
          as,
        });
      out.push({
        route: `${F}/invoices/kpis`,
        name: `manager ${who}: invoice KPIs`,
        template: `${F}/invoices/kpis`,
        reason: "MONEY AGGREGATES: the rolled-up totals of the scoped invoices. A sum is where a scope error that a list hides becomes a wrong number.",
        as,
      });
      out.push({
        route: `${F}/invoices/bulk-generate/preview`,
        name: `manager ${who}: bulk invoice generation preview`,
        template: `${F}/invoices/bulk-generate/preview?periodStart=2026-11-01&periodEnd=2026-11-30&utilitiesPeriod=SAME_AS_RENT`,
        reason: "MONEY ON A READ ROUTE: what the next bulk run WOULD bill, computed from rent schedules and utility charges. A read whose answer is a future posting.",
        as,
      });
      out.push({
        route: `${F}/payments`,
        name: `manager ${who}: his payments`,
        template: `${F}/payments`,
        reason: "THE OTHER HALF OF THE MONEY: receipts, with their allocations across rent, deposit, water, electricity and waste - six ruled Floats on one row.",
        as,
      });
      out.push({
        route: `${F}/payments`,
        name: `manager ${who}: his payments, page 2 limit 5`,
        template: `${F}/payments?page=2&limit=5`,
        reason: "The paged read on the payment register, for the reason page 2 is in the invoice plan.",
        as,
      });
      out.push({
        route: `${F}/accounts`,
        name: `manager ${who}: the cash and bank accounts`,
        template: `${F}/accounts`,
        reason: "CORE, not Property Management (the owner's cut of 16 November): the books cannot exist without an account. Company-scoped, with no building scope at all - the shape M1c found 500ing on PostgreSQL.",
        as,
      });
      out.push({
        route: `${F}/payment-methods`,
        name: `manager ${who}: the payment methods`,
        template: `${F}/payment-methods`,
        reason: "How money is taken. Company-scoped core.",
        as,
      });
      out.push({
        route: `${F}/bank-deposits`,
        name: `manager ${who}: the bank deposits`,
        template: `${F}/bank-deposits`,
        reason: "MONEY: cash banked, with the from- and to-account ids, which are relation-backed foreign keys on the PostgreSQL side.",
        as,
      });
      out.push({
        route: `${F}/owner-invoices`,
        name: `manager ${who}: the owner invoices`,
        template: `${F}/owner-invoices`,
        reason: "PROPERTY MANAGEMENT MONEY: how the managing agent charges an owner for managing. No manager building filter is applied by this controller, so this read is company-scoped THROUGH a manager - which is the application's own behaviour and is compared rather than assumed.",
        as,
      });
      out.push({
        route: `${F}/owner-invoices/kpis`,
        name: `manager ${who}: owner invoice KPIs`,
        template: `${F}/owner-invoices/kpis?month=${ownerInvoiceMonths[ownerInvoiceMonths.length - 1] ?? "2026-11"}`,
        reason: "The owner-invoice aggregates for a month the fixture actually holds, taken from OwnerInvoice.periodKey rather than from today's date, so the answer is not empty by accident.",
        as,
      });
      out.push({
        route: `${F}/owner-invoices/generate/preview`,
        name: `manager ${who}: owner invoice generation preview`,
        template: `${F}/owner-invoices/generate/preview?month=${ownerInvoiceMonths[ownerInvoiceMonths.length - 1] ?? "2026-11"}`,
        reason: "MONEY ON A READ ROUTE: what the next owner-invoice run WOULD raise, from unit fee settings and the owner ledger.",
        as,
      });
      out.push({
        route: `${F}/owner-invoice-payments`,
        name: `manager ${who}: the owner invoice payments`,
        template: `${F}/owner-invoice-payments`,
        reason: "MONEY: receipts against owner invoices, each carrying two balance SNAPSHOTS (invoiceBalanceAfter, ownerBalanceAfter) - a stored number that must survive the port exactly.",
        as,
      });
      out.push({
        route: `${F}/owner-payments`,
        name: `manager ${who}: the owner payments register`,
        template: `${F}/owner-payments`,
        reason: "The one route of this group that is NOT in `financialRoutes`: Manager.Routes.ts mounts `ownerPaymentsRouter` at /financial/owner-payments BEFORE /financial, and express matches in declaration order.",
        as,
      });
      out.push({
        route: `${F}/utility-charges`,
        name: `manager ${who}: the utility charges`,
        template: `${F}/utility-charges`,
        reason: "MONEY AND A RATE: `ratePerUnit` is a RATE verdict and `amount` is MONEY, and MONEY-VERDICTS.md's kWh case is exactly why the two are not the same kind. Scoped by the manager's buildings through their Units, not by a buildingId column.",
        as,
      });
      out.push({
        route: `${F}/utility-charges/units`,
        name: `manager ${who}: the units a utility charge may be raised on`,
        template: `${F}/utility-charges/units`,
        reason: "The unit picker behind the charge form: his buildings' units, with their live lease and tenant.",
        as,
      });
      /*
       * `type` and `month` are REQUIRED by this route's own query schema. The first version of this
       * plan sent neither, BOTH SIDES ANSWERED `400 {"type":[...],"month":[...]}`, and the
       * comparison was identical ON A MATCHED VALIDATION ERROR - a route in the plan, counted in
       * coverage, proving nothing about the data. The month is taken from the fixture's own charges
       * (28 WATER and 32 ELECTRICITY rows carry a periodEnd in 2026-09), never from today's date.
       */
      for (const type of ["ELECTRICITY", "WATER"]) {
        out.push({
          route: `${F}/utility-charges/report`,
          name: `manager ${who}: the ${type.toLowerCase()} meter report for 2026-09`,
          template: `${F}/utility-charges/report?type=${type}&month=2026-09`,
          reason: `The heaviest read of the group: ${type} meter readings aggregated per unit over the scoped charges, with previous and current readings and the units used. Both required query parameters are supplied and the month is one the fixture holds, so this compares THE REPORT rather than a matched validation error.`,
          as,
        });
      }
      out.push({
        route: `${F}/waafipay/availability`,
        name: `manager ${who}: whether WaafiPay is available`,
        template: `${F}/waafipay/availability`,
        reason: "A read of the company's own gateway settings. Included because a route that answers the same refusal on both sides must be SEEN to, not left out.",
        as,
      });

      // ---- the single-record reads, from the manager's OWN rows, capped and declared ---------
      for (const inv of myInvoices.slice(0, SINGLE_RECORD_CAP)) {
        const iid = id(inv._id);
        out.push({
          route: `${F}/invoices/:invoiceId`,
          name: `manager ${who}: invoice ${String(inv.invoiceNumber)}`,
          template: `${F}/invoices/{Invoice:${iid}}`,
          reason: "MONEY, the single-record read: totalAmount, rentAmount, securityDepositAmount, the three utility amounts, paidAmount and balance - nine ruled Floats on one row, each compared exactly.",
          as,
        });
        out.push({
          route: `${F}/invoices/:invoiceId/reminder-context`,
          name: `manager ${who}: reminder context of invoice ${String(inv.invoiceNumber)}`,
          template: `${F}/invoices/{Invoice:${iid}}/reminder-context`,
          reason: "The money figures a reminder message is rendered from. A read that composes the tenant, the unit and the balance into one answer.",
          as,
        });
      }
      if (myInvoices.length)
        out.push({
          route: `${F}/invoices/:invoiceId/waafi-status/:referenceId`,
          name: `manager ${who}: waafi status of invoice ${String(myInvoices[0].invoiceNumber)}`,
          template: `${F}/invoices/{Invoice:${id(myInvoices[0]._id)}}/waafi-status/no-such-waafi-reference`,
          reason:
            "DECLARED: the fixture holds ZERO WaafiPayTransaction rows (the live source holds none), so no real reference exists on EITHER side and this compares THE NOT-FOUND ANSWER. That is still an answer both sides must agree on - and it is reported in this lane's split as identical-because-both-sides-error, never counted as a reviewer-free pass.",
          as,
        });
      for (const p of myPayments.slice(0, SINGLE_RECORD_CAP)) {
        const pid = id(p._id);
        out.push({
          route: `${F}/payments/:paymentId`,
          name: `manager ${who}: payment ${String(p.receiptNumber)}`,
          template: `${F}/payments/{FinancialPayment:${pid}}`,
          reason: "MONEY: the receipt and its allocation across the five charge kinds. The allocation is the part a port cannot be allowed to round.",
          as,
        });
        out.push({
          route: `${F}/payments/:paymentId/receipt-context`,
          name: `manager ${who}: receipt context of payment ${String(p.receiptNumber)}`,
          template: `${F}/payments/{FinancialPayment:${pid}}/receipt-context`,
          reason: "The figures the printed receipt is rendered from - a verbatim money record in the sense ADR-056 gives the phrase.",
          as,
        });
      }
      for (const a of accounts.slice(0, SINGLE_RECORD_CAP)) {
        out.push({
          route: `${F}/accounts/:accountId`,
          name: `manager ${who}: account ${String(a.name)}`,
          template: `${F}/accounts/{Account:${id(a._id)}}`,
          reason: "MONEY: the account's balance and opening balance, and the ledger account behind it.",
          as,
        });
      }
      for (const oi of ownerInvoices.slice(0, SINGLE_RECORD_CAP)) {
        const oid = id(oi._id);
        out.push({
          route: `${F}/owner-invoices/:ownerInvoiceId`,
          name: `manager ${who}: owner invoice ${String(oi.invoiceNumber)}`,
          template: `${F}/owner-invoices/{OwnerInvoice:${oid}}`,
          reason: "MONEY: the owner invoice with its lines, and OwnerInvoiceLine carries its own ruled Floats.",
          as,
        });
        out.push({
          route: `${F}/owner-invoices/:ownerInvoiceId/message-context`,
          name: `manager ${who}: message context of owner invoice ${String(oi.invoiceNumber)}`,
          template: `${F}/owner-invoices/{OwnerInvoice:${oid}}/message-context`,
          reason: "The figures the owner's message is rendered from.",
          as,
        });
      }
      for (const op of ownerInvoicePayments.slice(0, SINGLE_RECORD_CAP)) {
        const opid = id(op._id);
        out.push({
          route: `${F}/owner-invoice-payments/:paymentId`,
          name: `manager ${who}: owner invoice payment ${String(op.receiptNumber)}`,
          template: `${F}/owner-invoice-payments/{OwnerInvoicePayment:${opid}}`,
          reason: "MONEY: the receipt and its two balance snapshots.",
          as,
        });
        out.push({
          route: `${F}/owner-invoice-payments/:paymentId/message-context`,
          name: `manager ${who}: message context of owner invoice payment ${String(op.receiptNumber)}`,
          template: `${F}/owner-invoice-payments/{OwnerInvoicePayment:${opid}}/message-context`,
          reason: "The figures the owner's receipt message is rendered from.",
          as,
        });
      }
      for (const t of myTenants.slice(0, SINGLE_RECORD_CAP)) {
        out.push({
          route: `${F}/tenants/:tenantId/payment-context`,
          name: `manager ${who}: payment context of tenant ${String(t.displayName)}`,
          template: `${F}/tenants/{Tenant:${id(t._id)}}/payment-context`,
          reason: "MONEY: what this tenant owes and on which invoices - the screen a manager takes a payment from. The outstanding figure is computed, not stored.",
          as,
        });
      }
      for (const o of owners.slice(0, SINGLE_RECORD_CAP)) {
        out.push({
          route: `${F}/owner-invoices/draft`,
          name: `manager ${who}: owner invoice draft for ${String(o.email)}`,
          template: `${F}/owner-invoices/draft?ownerId={User:${id(o._id)}}&month=${ownerInvoiceMonths[ownerInvoiceMonths.length - 1] ?? "2026-11"}`,
          reason:
            "THE ONE ROUTE OF THIS GROUP WHOSE REQUEST VALIDATION IS SHAPED LIKE A MONGODB ID. `ownerInvoiceDraftQuerySchema.ownerId` is " +
            "`z.string().trim().regex(/^[a-f\\d]{24}$/i)` (validation/admin/financial/OwnerInvoiceValidation.ts:9,30). A `cuid()` is " +
            "25 characters and begins with `c`, so the SAME logical request is admitted on the MongoDB side and refused 400 on the " +
            "PostgreSQL side. That is a difference about the PORT, not about the data, and it is declared by name with its content.",
          as,
        });
      }
    }

    /*
     * THE NEGATIVE CONTROL, and it is the reason an identical verdict here means something. The
     * company's fourth building is assigned to NO manager and carries an invoice of its own, so
     * `applyManagerBuildingId` must REFUSE it - for both managers, on both sides. A scope filter
     * that leaked would answer 200 here, and a scope filter that leaked identically on both sides
     * would still be caught, because what is compared is the refusal.
     */
    const assignedBuildings = new Set(assignments.filter((a) => a.isActive !== false && a.isDeleted !== true).map((a) => id(a.buildingId)));
    const unassigned = ctx.buildings.find((b) => !assignedBuildings.has(id(b._id)));
    if (unassigned) {
      for (const m of managers) {
        const mine = assignments
          .filter((a) => id(a.userId) === id(m._id) && a.isActive !== false && a.isDeleted !== true)
          .map((a) => id(a.buildingId));
        out.push({
          route: `${F}/invoices`,
          name: `manager ${String(m.email)}: REFUSED a building he is not assigned (${String(unassigned.name)})`,
          template: `${F}/invoices?buildingId={Building:${id(unassigned._id)}}`,
          reason: `THE NEGATIVE CONTROL: ${String(unassigned.name)} is assigned to no manager and holds an invoice of its own. The expected answer is the application's own refusal, and a 200 on either side would be a scope leak this comparison exists to find.`,
          as: { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine },
        });
      }
    }

    return out;
  },
};
