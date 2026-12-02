/*
 * M2 lane `m2-accounting` - PORTED ONTO MAIN BY TICKET 66 from origin/m2-accounting-hygiene-1126
 * (8044d740), scripts/ab-comparator/lanes.ts lines 452-839: the lane's comment block and its `Lane`
 * object, UNCHANGED except `const` -> `export const` and its `rules` line, which appends
 * ticket 66's derived resolve-id rules (rules-accounting-port66.ts). On its branch it lived inside lanes.ts; main
 * keeps each lane in its own lane-*.ts file, so it is here. Its rules are rules-accounting.ts, also
 * carried byte-for-byte from that branch.
 */
import type { Lane, LogicalRequest, Principal } from "./lanes";
import { MONEY_POINTERS } from "./normalisation";
import { ACCOUNTING_MONEY_POINTERS, ACCOUNTING_RULES } from "./rules-accounting";
import { ACCOUNTING_PORT66_RULES } from "./rules-accounting-port66";

const id = (v: unknown) => String(v);

// =============================================================================================
// m2-accounting - THE DOUBLE-ENTRY SIDE OF THE MONEY LANE.
//
// Three groups, 27 read routes: admin/accounting (17), admin/expenses (5), manager/expenses (5).
//
// WHY THIS LANE IS DIFFERENT FROM EVERY LANE BEFORE IT. The other lanes compare records. This one
// compares ARITHMETIC OVER records: a trial balance, a balance sheet, a profit and loss, a tenant
// receivable aged by bucket. A balance sheet that differs by a cent is a wrong answer that looks
// like a rounding artefact, so:
//
//   1. EVERY REPORT IS ASKED FOR WITH EXPLICIT DATES as well as with none. The handlers default
//      `asOf` / `from` / `to` to TODAY in the Company's time zone (AccountingController's
//      `todayKey`), so a default-parameter request puts a CLOCK in the response. Both sides compute
//      it independently, seconds apart, so it agrees - but a report compared only at today's date
//      is a report compared at one arbitrary point. The explicit-date requests are the comparison;
//      the default-parameter ones exist so the clock path is exercised rather than avoided.
//      (26 Nov 2026, ruling G: the default-parameter requests are now sent with the dates the
//      default chose that day, PINNED - see the note at the four reports below for why, and for
//      when to put the no-dates requests back.)
//   2. THE ACCOUNT HISTORY IS ASKED FOR ON ALL 36 LEDGER ACCOUNTS, not a sample. The history is
//      where a journal line reaches a response with its debit and its credit, and the trial balance
//      is the same lines summed: if the two disagree, one of them is wrong, and asking all 36 is
//      what makes that visible.
//   3. ONE JOURNAL ENTRY PER `sourceType` - 19 of the 311 - rather than 19 chosen ones, taken by
//      the FIRST entry of each kind in `_id` order. Every posting path in the product
//      (INVOICE, PAYMENT, OWNER_INVOICE, EXPENSE, STOCK_IN, SUPPLY_USAGE, SHOP_SALE, TRANSFER,
//      PAYROLL_LINE, BULK_UTILITY_BILL, ... ) therefore has one entry's debits and credits compared.
//   4. BOTH MANAGERS ARE IN THE PLAN. Hassan is assigned TWO buildings and Sahra ONE, so a scope
//      filter that behaved differently on PostgreSQL would have to behave differently twice in the
//      same way to hide - and `manager/expenses` is the SAME FIVE HANDLERS as `admin/expenses`
//      behind a different middleware chain, which is why both groups are in one worker.
//
// DECLARED, because an empty answer must be readable as declared rather than as a fault:
//   - `GET /manual-journals` answers over ZERO rows on both sides. The source holds 0 journal
//     entries with `isManual: true` (311 entries, none manual), and the only way to create one is
//     `POST /manual-journals`, which is a WRITE and is not in M2. It is compared, it is identical,
//     and it is identical BECAUSE BOTH SIDES ARE EMPTY. It proves the shape of the empty answer and
//     nothing about manual journals.
//   - The stock subledger that `/settings`, `/system-start/preview` and `/reports/health-check`
//     read answers over zero `StockBatch` rows on both sides: `StockBatch` is a declared reduction
//     of model-set-accounting.json (a polymorphic `itemId` the migration cannot resolve).
// =============================================================================================
export const m2Accounting: Lane = {
  name: "m2-accounting",
  fixtureModels: [
    /*
     * The models the comparator RESOLVES IDS THROUGH, not the whole migrated set. It is every model
     * a request template names PLUS every model a `resolve-id` rule names, and the second half is
     * the one that is easy to get wrong: `readIdResolution` builds `byPostgresId` over THIS LIST
     * ONLY, so a rule naming a model that is absent here reports
     * "UNRESOLVED: the PostgreSQL id ... has no legacy_id in the fixture" on every row - a
     * difference about this list rather than about the port. Tenant, Account, JournalLine and
     * MaintenanceRequest are here for exactly that reason and not because a template names them.
     *
     * The 51-table starting point is asserted separately, by scripts/m2/run-accounting.sh, with
     * counts and checksums computed inside PostgreSQL. This list is what run.ts reads back from
     * BOTH databases and requires to be equal before it sends a single request.
     */
    "Company",
    "Building",
    "Unit",
    "User",
    "Tenant",
    "Account",
    "LedgerAccount",
    "JournalEntry",
    "JournalLine",
    "ExpenseCategory",
    "Expense",
    "MaintenanceRequest",
    /*
     * AND THE TEN MODELS `JournalEntry.sourceId` CAN POINT AT, which is the half that cost this
     * lane a run to find. The rule for `/data/lines/[]/source/id` names twelve models and the id
     * still came back as a difference on all 1,352 of its records - not because the rule was wrong
     * but because `readIdResolution` builds its map over THIS LIST, so an Invoice id had no entry
     * and the rule answered "UNRESOLVED: the PostgreSQL id has no legacy_id in the fixture". The
     * message was exactly right and the list was the thing that was wrong. A `resolve-id` rule
     * naming a model absent from here cannot resolve anything.
     */
    "Invoice",
    "FinancialPayment",
    "Lease",
    "OwnerInvoice",
    "OwnerInvoicePayment",
    "OwnerLedgerTransaction",
    "PosSale",
    "BankDeposit",
    "BulkUtilityBill",
    "BulkUtilityBillPayment",
    /*
     * AND Supplier, which the comparator asked for in a second voice. `/data/parties/rows` is
     * sorted by RESOLVED identity, and a ledger account's parties are Tenants, Users (owners) OR
     * SUPPLIERS. With Supplier absent here every supplier row keyed as `UNRESOLVED:<cuid>`, the
     * sort could not align the two sides, and seventeen differences said the suppliers' names,
     * balances and line counts had changed when rows 0 and 1 had merely swapped places.
     */
    "Supplier",
  ],
  // TICKET 66: the branch's rules, then the port's derived resolve-id rules (rules-accounting-port66.ts).
  rules: [...ACCOUNTING_RULES, ...ACCOUNTING_PORT66_RULES],
  moneyPointers: { ...MONEY_POINTERS, ...ACCOUNTING_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const users = await ctx.db.collection("User").find({}).sort({ email: 1 }).toArray();
    const assignments = await ctx.db.collection("StaffAssignment").find({}).sort({ _id: 1 }).toArray();
    const ledgerAccounts = await ctx.db.collection("LedgerAccount").find({}).sort({ _id: 1 }).toArray();
    const journalEntries = await ctx.db.collection("JournalEntry").find({}).sort({ _id: 1 }).toArray();
    const categories = await ctx.db.collection("ExpenseCategory").find({}).sort({ _id: 1 }).toArray();
    const expenses = await ctx.db.collection("Expense").find({}).sort({ _id: 1 }).toArray();

    const A = "/api/v1/admin/accounting";
    const AE = "/api/v1/admin/expenses";
    const ME = "/api/v1/manager/expenses";
    /*
     * THE PERIOD, written down rather than relative to now. The source's activity runs from the
     * Books Start Date (2026-08-01, BooksSettings.booksStartDate) to November, so this window holds
     * every posting: a report over it is a report over all of the books. A window computed from
     * `new Date()` would make the artifact move every day and the comparison unreproducible.
     */
    const FROM = "2026-08-01";
    const TO = "2026-11-30";
    const ASOF = "2026-11-30";

    // ---- admin/accounting: the two settings reads and the two previews --------------------
    out.push({
      route: `${A}/settings`,
      name: "books settings",
      template: `${A}/settings`,
      reason: "BooksSettings plus `getFirstActivity`, which is NINE first-row-by-date reads across Invoice, FinancialPayment, Expense, BulkUtilityBill, SupplierBill, PosSale, StockBatch, OwnerLedgerTransaction and AccountTransaction. Nine `take: 1` queries whose ORDER decides the answer is exactly the shape a database swap moves.",
    });
    out.push({
      route: `${A}/system-start/preview`,
      name: "system start preview, no date",
      template: `${A}/system-start/preview`,
      reason: "The handler's own default path, with `req.query.date` undefined.",
    });
    out.push({
      route: `${A}/system-start/preview`,
      name: `system start preview at ${FROM}`,
      template: `${A}/system-start/preview?date=${FROM}`,
      reason: "What the Books Start Date would bring forward, at the date it actually is: the preview counts and sums the records before it, so it is money arithmetic over a date boundary.",
    });
    out.push({
      route: `${A}/system-start/change-preview`,
      name: "change preview at 2026-09-01",
      template: `${A}/system-start/change-preview?date=2026-09-01`,
      reason: "What MOVING a started date would do - a month later than the real start, so the preview has records on both sides of the boundary to count.",
    });

    // ---- the chart, the pickers, the subledgers ------------------------------------------
    out.push({
      route: `${A}/chart`,
      name: "chart of accounts",
      template: `${A}/chart`,
      reason: "All 36 LedgerAccounts with their balances: the whole double-entry structure in one answer.",
    });
    out.push({
      route: `${A}/ledger-accounts`,
      name: "postable ledger accounts",
      template: `${A}/ledger-accounts`,
      reason: "The picker list - active, postable accounts only, so it also compares the active filter.",
    });
    out.push({
      route: `${A}/tenant-balances`,
      name: "tenant balances",
      template: `${A}/tenant-balances`,
      reason: "Tenant Receivable by charge and Security Deposits received / not yet: a subledger summed from invoices and payments, which is money arithmetic over 93 invoices and 90 payments.",
    });
    out.push({
      route: `${A}/tenant-receivable`,
      name: "tenant receivable per tenant, aged",
      template: `${A}/tenant-receivable`,
      reason: "The same subledger split PER TENANT and AGED into buckets. Aging is arithmetic over dates AND money, and 32 tenants means 32 chances for one of them to differ.",
    });
    out.push({
      route: `${A}/split-problems`,
      name: "payment split problems",
      template: `${A}/split-problems`,
      reason: "Invoices whose payments pay a charge more than it billed: a comparison of two sums per charge, per invoice. An answer that differs here is a different list of money defects.",
    });
    out.push({
      route: `${A}/opening-balances`,
      name: "opening balances",
      template: `${A}/opening-balances`,
      reason: "THE PRE-FILL, AND A GET THAT WRITES: the handler calls `prepareOpeningBalances` and `stockSubledger().openLegacyItems` before it reads. Compared because it is a read route of this group; the writing is asserted by row count in scripts/m2/declared-drift-accounting.json rather than pinned by content.",
    });

    // ---- the four reports, each with explicit dates AND with the handler's own default ----
    // RULING G, 26 November 2026: a declaration that expires by the clock fails for a reason that
    // has nothing to do with the code. The second request of each pair below used to be sent with
    // NO dates, so the handler defaulted to today - and while the PostgreSQL side 500s on `isSet`,
    // the declared difference at `/data` is the WHOLE MongoDB body, which carried `asOfDay`/`toDay`
    // = the day it was recorded. The declaration's content hash therefore expired every midnight
    // (the lane's FAIL of 26 Nov 04:18, judged EXPIRED_BY_DAY by judge-stale-declarations.mjs).
    //
    // It is now sent with the dates that default produced on 26 Nov 2026 in the Company's time
    // zone: `asOf` = that day; `from` = the first of that month and `to` = that day.
    //
    // WHAT THIS GIVES UP, stated so nobody has to find it: THE CLOCK PATH IS NO LONGER EXERCISED.
    // Once the isSet translation lands and both sides answer 200, a no-dates request compares two
    // live bodies and needs no declaration at all - PUT IT BACK THEN. Until then it cannot be
    // declared by content without the declaration carrying the day.
    const PINNED_DAY = "2026-11-26";
    const PINNED_MONTH_START = "2026-11-01";
    for (const [path, name, explicit, pinned, why] of [
      [`${A}/reports/balance-sheet`, "balance sheet", `?asOf=${ASOF}`, `?asOf=${PINNED_DAY}`, "Assets = Liabilities + Equity, summed from 1,399 journal lines. A cent of difference here is a wrong balance sheet."],
      [`${A}/reports/trial-balance`, "trial balance", `?asOf=${ASOF}`, `?asOf=${PINNED_DAY}`, "Every account's debit and credit total, and they must equal each other. The one report where a difference of 0.01 on ONE line is both arithmetically fatal and visually invisible."],
      [`${A}/reports/profit-and-loss`, "profit and loss", `?from=${FROM}&to=${TO}`, `?from=${PINNED_MONTH_START}&to=${PINNED_DAY}`, "Revenue less expense over a period: a sum restricted by a date range, so it compares the range boundary as well as the arithmetic."],
      [`${A}/reports/expenses`, "expenses report", `?from=${FROM}&to=${TO}`, `?from=${PINNED_MONTH_START}&to=${PINNED_DAY}`, "The expense breakdown by category over the same period, which must agree with the P&L's expense total and with summary-by-category."],
    ] as const) {
      out.push({ route: path, name: `${name}, dates given (${explicit})`, template: `${path}${explicit}`, reason: why });
      out.push({
        route: path,
        name: `${name}, the handler's default dates as of 26 Nov 2026, pinned (${pinned})`,
        template: `${path}${pinned}`,
        reason: "The dates the handler's own default chose on 26 November 2026 in the Company's time zone, sent explicitly. It was a no-dates request until ruling G: a declared difference whose content carries the day it was recorded expires at midnight. The clock path itself is NOT exercised by this request.",
      });
    }
    out.push({
      route: `${A}/reports/profit-and-loss`,
      name: "profit and loss with the previous period",
      template: `${A}/reports/profit-and-loss?from=${FROM}&to=${TO}&compare=1`,
      reason: "`compare=1` makes the handler compute `previousPeriod(from, to)` and run the whole report twice. Two periods of arithmetic in one answer.",
    });
    out.push({
      route: `${A}/reports/health-check`,
      name: "books health check",
      template: `${A}/reports/health-check`,
      reason: "The books checked against their own records: every subledger reconciled against its control account. It is the one route whose PURPOSE is to find a money discrepancy, so the two sides' answers must agree on there being none - and it is a GET THAT WRITES (`openLegacyItems`).",
    });

    // ---- the expenses report, FILTERED BY BUILDING -----------------------------------------
    // The one request in this plan written to make a specific defect visible rather than to
    // exercise a path: the handler validates `buildingId` with /^[a-f0-9]{24}$/i, which is the
    // shape of a MongoDB ObjectId and NOT the shape of a cuid(). See the lane's declaration file.
    for (const b of ctx.buildings) {
      out.push({
        route: `${A}/reports/expenses`,
        name: `expenses report filtered to building ${String(b.name)}`,
        template: `${A}/reports/expenses?from=${FROM}&to=${TO}&buildingId={Building:${id(b._id)}}`,
        reason: "The breakdown restricted to one building. The handler accepts `buildingId` ONLY when it matches /^[a-f0-9]{24}$/i - a hard-coded ObjectId shape - and silently treats anything else as 'no filter'. A cuid() does not match it, so this request asks the two sides the same question and one of them answers about the whole company.",
      });
    }

    // ---- the account history, on EVERY ledger account --------------------------------------
    for (const a of ledgerAccounts) {
      out.push({
        route: `${A}/ledger-accounts/:ledgerAccountId/history`,
        name: `history of ${String(a.name)}${a.code ? ` (${String(a.code)})` : ""} ${id(a._id).slice(-6)}`,
        template: `${A}/ledger-accounts/{LedgerAccount:${id(a._id)}}/history?from=${FROM}&to=${TO}`,
        reason: "Every journal line that touched this account in the period, with its debit, its credit and the running balance. The trial balance is these same lines summed, so the two reads cross-check each other.",
      });
    }

    // ---- one journal entry per sourceType --------------------------------------------------
    const seenSource = new Set<string>();
    for (const j of journalEntries) {
      const kind = String(j.sourceType ?? "(none)");
      if (seenSource.has(kind)) continue;
      seenSource.add(kind);
      out.push({
        route: `${A}/journal-entries/:entryId`,
        name: `journal entry, first of sourceType ${kind}`,
        template: `${A}/journal-entries/{JournalEntry:${id(j._id)}}`,
        reason: `The entry and all its lines for one posting path (${kind}). One per sourceType, taken as the first in _id order, so every way the product posts money has an entry compared.`,
      });
    }

    // ---- the manual journals list, and its paging ------------------------------------------
    out.push({
      route: `${A}/manual-journals`,
      name: "manual journals, default paging",
      template: `${A}/manual-journals`,
      reason: "DECLARED EMPTY ON BOTH SIDES: the source holds no JournalEntry with isManual: true, and the only way to make one is a WRITE. Compared so the empty answer's shape is compared, and reported as identical-because-empty rather than counted as a pass.",
    });
    out.push({
      route: `${A}/manual-journals`,
      name: "manual journals, skip=0 take=2",
      template: `${A}/manual-journals?skip=0&take=2`,
      reason: "`skip`/`take` are translated by the database, which is exactly the kind of thing that moves in a swap - even over zero rows, where `total` and `pages` are still computed.",
    });

    // ---- admin/expenses and manager/expenses: THE SAME FIVE HANDLERS -----------------------
    const managers = users.filter((u) => u.role === "MANAGER" && !u.isDeleted);
    type Portal = { prefix: string; label: string; as?: Principal };
    const portals: Portal[] = [{ prefix: AE, label: "admin" }];
    for (const m of managers) {
      const mine = assignments
        .filter((a) => a.userId && id(a.userId) === id(m._id) && a.isActive !== false)
        .map((a) => id(a.buildingId));
      portals.push({
        prefix: ME,
        label: `manager ${String(m.email).split("@")[0]} (${mine.length} building${mine.length === 1 ? "" : "s"})`,
        as: { userMongoId: id(m._id), role: "MANAGER", buildingMongoIds: mine },
      });
    }

    for (const p of portals) {
      const scope = p.as ? ` Scoped by this manager's own StaffAssignments, resolved per side.` : "";
      out.push({
        route: `${p.prefix}`,
        name: `${p.label}: expenses, default paging`,
        template: p.prefix,
        reason: `The expense list, ordered createdAt desc and paged. 20 expenses with only FIVE DISTINCT createdAt values, so the order is NOT TOTAL and the tie-breaking is the database's choice - which is the finding this request exists to expose.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      out.push({
        route: `${p.prefix}`,
        name: `${p.label}: expenses, skip=0 take=5`,
        template: `${p.prefix}?skip=0&take=5`,
        reason: `Page 1 of a NON-TOTALLY-ORDERED paged list. With five distinct createdAt values over 20 rows, which five rows are "page 1" is decided by the database, not by the query.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      out.push({
        route: `${p.prefix}`,
        name: `${p.label}: expenses, skip=5 take=5`,
        template: `${p.prefix}?skip=5&take=5`,
        reason: `Page 2 of the same list, which is where a non-total order stops being cosmetic: a row can appear on both pages or on neither.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      out.push({
        route: `${p.prefix}`,
        name: `${p.label}: expenses, includeCancelled=true`,
        template: `${p.prefix}?includeCancelled=true`,
        reason: `The cancelled branch of the where clause. The source holds ZERO cancelled expenses, so this compares the same 20 rows through a different filter and proves the filter rather than the data.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      out.push({
        route: `${p.prefix}`,
        name: `${p.label}: expenses, status=CANCELLED`,
        template: `${p.prefix}?status=CANCELLED`,
        reason: `DECLARED EMPTY ON BOTH SIDES: the handler's cancelledAt-is-not-null branch over zero cancelled expenses. Compared for the shape of the empty answer.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      for (const b of ctx.buildings) {
        out.push({
          route: `${p.prefix}`,
          name: `${p.label}: expenses of building ${String(b.name)}`,
          template: `${p.prefix}?branchId={Building:${id(b._id)}}`,
          reason: `The list filtered to one building. On the manager portal this goes through \`managerBuildingIdFilter\`, which REFUSES a building outside his assignments - so the same four requests are four answers for the admin, two allowed and two refused for Hassan, and one allowed and three refused for Sahra.${scope}`,
          ...(p.as ? { as: p.as } : {}),
        });
      }
      for (const c of categories) {
        out.push({
          route: `${p.prefix}`,
          name: `${p.label}: expenses of category ${String(c.name)}`,
          template: `${p.prefix}?categoryId={ExpenseCategory:${id(c._id)}}`,
          reason: `The list filtered to one category, for all six categories, so the breakdown in summary-by-category can be cross-checked against the lists it is a summary of.${scope}`,
          ...(p.as ? { as: p.as } : {}),
        });
      }
      out.push({
        route: `${p.prefix}/summary-by-category`,
        name: `${p.label}: expense summary by category`,
        template: `${p.prefix}/summary-by-category`,
        reason: `A groupBy with _sum over money, which is a DATABASE-SIDE aggregation rather than a sum in JavaScript - the thing most likely to differ between two engines.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      out.push({
        route: `${p.prefix}/categories`,
        name: `${p.label}: expense categories`,
        template: `${p.prefix}/categories`,
        reason: `All six categories with their expense counts, ordered by name.${scope}`,
        ...(p.as ? { as: p.as } : {}),
      });
      for (const c of categories) {
        out.push({
          route: `${p.prefix}/categories/:categoryId`,
          name: `${p.label}: category ${String(c.name)}`,
          template: `${p.prefix}/categories/{ExpenseCategory:${id(c._id)}}`,
          reason: `The single-record read, for every category rather than one.${scope}`,
          ...(p.as ? { as: p.as } : {}),
        });
      }
      for (const e of expenses) {
        out.push({
          route: `${p.prefix}/:expenseId`,
          name: `${p.label}: expense ${String(e.title)} ${id(e._id).slice(-6)}`,
          template: `${p.prefix}/{Expense:${id(e._id)}}`,
          reason: `Every expense in the fixture, one request each: the single-record read with its category, building, unit and owner-charge state.${scope}`,
          ...(p.as ? { as: p.as } : {}),
        });
      }
    }

    return out;
  },
};
