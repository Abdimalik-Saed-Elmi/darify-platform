/*
 * M2 lane `m2-hrm-branches` - PORTED ONTO MAIN BY TICKET 66 from origin/m2-hrm-branches (dd2d600b),
 * scripts/ab-comparator/lanes.ts lines 823-995 (the lane's comment block and its `Lane` object),
 * UNCHANGED except `const m2HrmBranches` -> `export const`. Rules: rules-hrm-branches.ts, byte-for-byte.
 */
import type { Lane, LogicalRequest } from "./lanes";
import { MONEY_POINTERS } from "./normalisation";
import { HRM_BRANCHES_MONEY_POINTERS, HRM_BRANCHES_RULES } from "./rules-hrm-branches";

const id = (v: unknown) => String(v);

// =============================================================================================
// m2-hrm-branches - PAYROLL, AND THE LEGACY /branches ALIAS OF THE BUILDING AGGREGATE.
//
// Two groups, 28 read routes: admin/hrm (17), admin/branches (11).
//
// HRM IS MONEY. A payslip is basic + allowances - deductions - advance recovery = net, and every
// one of those is a ruled MONEY Float, twice over (PayrollLine and its Payslip snapshot), plus a
// Json breakdown that carries amounts AND an Allowance id inside a Json value.
//
// THE PLAN IS EVERY ROW, NOT A SAMPLE: the source holds 5 employees, 5 salary structures,
// 1 allowance, 1 advance, 3 payrolls, 15 lines and 15 payslips, and each one is asked for by id.
//
// DECLARED, because an empty answer must be readable as declared rather than as a fault:
//   - The source holds ZERO Designation and ZERO Deduction documents, and the only way to make one
//     is a WRITE, which is not in M2. So `GET /designations` and `GET /deductions` answer over zero
//     rows on both sides (identical BECAUSE EMPTY), and `GET /designations/:id` and
//     `GET /deductions/:id` can only be reached with an id that is not a Designation / Deduction -
//     so they compare THE REFUSAL (a matched error) and nothing about a record.
//   - Every `:id` route is ALSO asked with a wrong-kind id (a real id of another model, resolved per
//     side so it is well-formed on both), so the not-found branch is compared on every route and
//     not only on the two that have nothing else.
//
// ORDER, MEASURED ON THE SOURCE RATHER THAN ASSUMED (26 November). Not one list read of these 28
// carries an id tiebreak (find-id-ordered-reads.mjs: 0 primary, 0 tiebreak), so every orderBy
// here is total only if its key happens to be unique in the data:
//     salary-structures   effectiveFrom desc      5 rows, 1 distinct value   NOT TOTAL -> narrowed
//     staff               fullName asc            5 rows, 5 distinct         total on this data
//     payslips            createdAt desc          15 rows, 15 distinct       total on this data
//     payrolls            year desc, month desc   3 rows, 3 distinct         total on this data
//     branch users        createdAt desc          14 users, 14 distinct      total on this data
//     branches (PAGED)    createdAt desc          4 rows, 4 distinct         total on this data
//     allowances, advances                        1 row each                 trivially total
// Under the owner's ruling the ONE list whose ORDER BY does not order it (salary-structures) is
// narrowed to membership in rules-hrm-branches.ts. The others are compared IN ORDER, because on
// this data their order is determined - and each is one equal key away from not being. The
// branches list is the one that also PAGES (skip/take) with no id tiebreak.
// =============================================================================================
export const m2HrmBranches: Lane = {
  name: "m2-hrm-branches",
  fixtureModels: [
    // Every model a template names, plus every model a `resolve-id` rule names (readIdResolution
    // builds its map over THIS list only - the accounting lane's hard-won note above).
    "Company",
    "Building",
    "Unit",
    "UnitType",
    "User",
    "Account",
    "Tenant",
    "Lease",
    "MaintenanceRequest",
    "StaffAssignment",
    "Facility",
    // Named by a resolve-id rule (/data/documents/[]/id on the single-branch read), not by a template.
    "Document",
    "Designation",
    "Allowance",
    "Deduction",
    "Employee",
    "SalaryStructure",
    "SalaryStructureAllowance",
    "SalaryStructureDeduction",
    "Payroll",
    "PayrollLine",
    "SalaryAdvance",
    "Payslip",
  ],
  rules: HRM_BRANCHES_RULES,
  moneyPointers: { ...MONEY_POINTERS, ...HRM_BRANCHES_MONEY_POINTERS },
  plan: async (ctx) => {
    const out: LogicalRequest[] = [];
    const col = (name: string) => ctx.db.collection(name).find({}).sort({ _id: 1 }).toArray();
    const employees = await col("Employee");
    const allowances = await col("Allowance");
    const deductions = await col("Deduction");
    const designations = await col("Designation");
    const structures = await col("SalaryStructure");
    const advances = await col("SalaryAdvance");
    const payrolls = await col("Payroll");
    const lines = await col("PayrollLine");
    const payslips = await col("Payslip");
    const maintenance = await col("MaintenanceRequest");
    const assignments = await col("StaffAssignment");
    const users = await col("User");

    const H = "/api/v1/admin/hrm";
    const B = "/api/v1/admin/branches";
    const tail = (v: unknown) => id(v).slice(-6);
    // A real, well-formed id that is NOT of the kind the route wants: the Company's own.
    const WRONG = `{Company:${id(ctx.companies[0]._id)}}`;
    const wrongWhy =
      "THE NOT-FOUND BRANCH: a real id of the wrong kind (the Company's), resolved per side so it is well-formed on both. Compares the refusal, and says nothing about a record.";

    // ---- the five catalogue lists, each with and without inactive rows ---------------------
    const catalogues: Array<[string, string, Array<Record<string, unknown>>, string, string, string]> = [
      ["designations", "designation", designations, "Designation", ":designationId", "Job titles. ZERO rows in the source: identical-because-empty, declared."],
      ["allowances", "allowance", allowances, "Allowance", ":allowanceId", "MONEY: Allowance.amount is a ruled MONEY Float, and it is what a payslip's allowance total is computed FROM."],
      ["deductions", "deduction", deductions, "Deduction", ":deductionId", "MONEY: Deduction.amount. ZERO rows in the source: identical-because-empty, declared."],
      ["salary-structures", "salary structure", structures, "SalaryStructure", ":structureId", "MONEY: basicSalary and grossSalary, with the structure's allowances and deductions joined through two join tables."],
      ["staff", "employee", employees, "Employee", ":employeeId", "The staff register: Employee joined to its User, Designation and current SalaryStructure."],
    ];
    for (const [seg, label, rows, model, param, why] of catalogues) {
      out.push({ route: `${H}/${seg}`, name: `${label}s, active only`, template: `${H}/${seg}`, reason: `${why} The default where clause (isActive: true).` });
      out.push({ route: `${H}/${seg}`, name: `${label}s, includeInactive=true`, template: `${H}/${seg}?includeInactive=true`, reason: "The other branch of the where clause." });
      for (const r of rows) {
        out.push({ route: `${H}/${seg}/${param}`, name: `${label} ${tail(r._id)}`, template: `${H}/${seg}/{${model}:${id(r._id)}}`, reason: `Every ${label} in the fixture, one request each.` });
      }
      out.push({ route: `${H}/${seg}/${param}`, name: `${label} that does not exist`, template: `${H}/${seg}/${WRONG}`, reason: wrongWhy });
    }

    // ---- advances --------------------------------------------------------------------------
    out.push({ route: `${H}/advances`, name: "salary advances", template: `${H}/advances`, reason: "MONEY: amount, remainingBalance, recoveredAmount - and recoveredByPayrollLineId, an opaque id with no relation behind it." });
    for (const a of advances) out.push({ route: `${H}/advances/:advanceId`, name: `advance ${tail(a._id)}`, template: `${H}/advances/{SalaryAdvance:${id(a._id)}}`, reason: "Every advance in the fixture." });
    out.push({ route: `${H}/advances/:advanceId`, name: "advance that does not exist", template: `${H}/advances/${WRONG}`, reason: wrongWhy });

    // ---- payrolls, every line, every payslip -----------------------------------------------
    out.push({ route: `${H}/payrolls`, name: "payroll runs", template: `${H}/payrolls`, reason: "The three payroll runs, ordered year desc then month desc, each with its line count and totals." });
    for (const p of payrolls) {
      const label = `${String(p.year)}-${String(p.month).padStart(2, "0")}`;
      out.push({ route: `${H}/payrolls/:payrollId`, name: `payroll ${label}`, template: `${H}/payrolls/{Payroll:${id(p._id)}}`, reason: "MONEY IN NO COLUMN: the run with all its lines, and whatever period totals the handler sums from them." });
      out.push({ route: `${H}/payslips`, name: `payslips of payroll ${label}`, template: `${H}/payslips?payrollId={Payroll:${id(p._id)}}`, reason: "The payslip list filtered by run: a filter on a relation-backed id." });
    }
    out.push({ route: `${H}/payrolls/:payrollId`, name: "payroll that does not exist", template: `${H}/payrolls/${WRONG}`, reason: wrongWhy });
    for (const l of lines) {
      out.push({ route: `${H}/payrolls/:payrollId/lines/:lineId`, name: `payroll line ${tail(l._id)}`, template: `${H}/payrolls/{Payroll:${id(l.payrollId)}}/lines/{PayrollLine:${id(l._id)}}`, reason: "MONEY: six ruled MONEY Floats and two Json breakdowns per line, for every one of the 15 lines." });
    }
    if (payrolls.length && lines.length) {
      const other = payrolls.find((p) => id(p._id) !== id(lines[0].payrollId)) ?? payrolls[0];
      out.push({ route: `${H}/payrolls/:payrollId/lines/:lineId`, name: "payroll line asked for under the WRONG payroll", template: `${H}/payrolls/{Payroll:${id(other._id)}}/lines/{PayrollLine:${id(lines[0]._id)}}`, reason: "A real line under a real payroll that is not its own: compares the parent check, which is a second id in the where clause." });
    }
    out.push({ route: `${H}/payslips`, name: "payslips, no filter", template: `${H}/payslips`, reason: "All 15 payslips, ordered createdAt desc with no id tiebreak: 15 distinct createdAt values on this data, so the order is determined and is compared." });
    for (const e of employees) {
      out.push({ route: `${H}/payslips`, name: `payslips of employee ${String(e.employeeCode ?? tail(e._id))}`, template: `${H}/payslips?employeeId={Employee:${id(e._id)}}`, reason: "The payslip list filtered by employee." });
    }
    for (const s of payslips) out.push({ route: `${H}/payslips/:payslipId`, name: `payslip ${tail(s._id)}`, template: `${H}/payslips/{Payslip:${id(s._id)}}`, reason: "MONEY: the payslip SNAPSHOT of its line - the same six totals stored a second time, so a migration that moved one copy and not the other shows here." });
    out.push({ route: `${H}/payslips/:payslipId`, name: "payslip that does not exist", template: `${H}/payslips/${WRONG}`, reason: wrongWhy });

    // ---- admin/branches: the building aggregate under its legacy alias ---------------------
    out.push({ route: B, name: "branches, default paging", template: B, reason: "The list read on the aggregate's root, reached through the legacy alias." });
    out.push({ route: B, name: "branches, page 1 limit 2", template: `${B}?page=1&limit=2`, reason: "The same read paged: skip/take are translated by the database." });
    for (const b of ctx.buildings) {
      const bid = id(b._id);
      const bname = String(b.name);
      const t = `${B}/{Building:${bid}}`;
      out.push({ route: `${B}/:branchId`, name: `branch ${bname}`, template: t, reason: "The single-record read, for every building." });
      out.push({ route: `${B}/:branchId/report`, name: `report of ${bname}`, template: `${t}/report`, reason: "MONEY IN NO COLUMN: the building report aggregates leases, invoices and payments into totals." });
      out.push({ route: `${B}/:branchId/reports`, name: `reports of ${bname}`, template: `${t}/reports`, reason: "The SAME handler mounted on a router whose param is `branchId`, where the handler reads `req.params.buildingId`. Asked for every building so that, if the alias answers about a building other than the one named, four requests show it." });
      out.push({ route: `${B}/:branchId/reports/summary`, name: `reports summary of ${bname}`, template: `${t}/reports/summary`, reason: "As /reports: the same handler at a second path." });
      out.push({ route: `${B}/:branchId/units`, name: `units of ${bname}`, template: `${t}/units`, reason: "The leaf list under a building, ordered by floorNumber then unitNumber." });
      out.push({ route: `${B}/:branchId/maintenance-requests`, name: `maintenance requests of ${bname}`, template: `${t}/maintenance-requests`, reason: "The building's maintenance list, joining Unit and User." });
      out.push({ route: `${B}/:branchId/users`, name: `users of ${bname}`, template: `${t}/users`, reason: "Users with an active StaffAssignment on this building: a `some` filter through a relation, ordered createdAt desc." });
      for (const mr of maintenance.filter((r) => r.buildingId && id(r.buildingId) === bid)) {
        out.push({ route: `${B}/:branchId/maintenance-requests/:maintenanceId`, name: `maintenance ${tail(mr._id)} of ${bname}`, template: `${t}/maintenance-requests/{MaintenanceRequest:${id(mr._id)}}`, reason: "Every maintenance request, under its own building." });
      }
      for (const u of ctx.units.filter((x) => x.buildingId && id(x.buildingId) === bid)) {
        out.push({ route: `${B}/:branchId/units/:unitId`, name: `unit ${String(u.unitNumber)} of ${bname}`, template: `${t}/units/{Unit:${id(u._id)}}`, reason: "Every unit, one request each." });
      }
      const staff = assignments.filter((a) => a.buildingId && id(a.buildingId) === bid && a.isActive !== false && a.isDeleted !== true);
      for (const a of staff) {
        out.push({ route: `${B}/:branchId/users/:userId`, name: `user ${tail(a.userId)} of ${bname}`, template: `${t}/users/{User:${id(a.userId)}}`, reason: "Every user assigned to the building, read through the assignment filter." });
      }
      // A real user who is NOT assigned to this building: the scope refusal.
      const outsider = users.find((u) => !staff.some((a) => id(a.userId) === id(u._id)));
      if (outsider) {
        out.push({ route: `${B}/:branchId/users/:userId`, name: `user ${tail(outsider._id)} NOT assigned to ${bname}`, template: `${t}/users/{User:${id(outsider._id)}}`, reason: "A real user with no assignment on this building: compares the scope refusal, on every building including the ones with no staff at all." });
      }
    }
    out.push({ route: `${B}/:branchId`, name: "branch that does not exist", template: `${B}/${WRONG}`, reason: wrongWhy });
    out.push({ route: `${B}/:branchId/users`, name: "users of a branch that does not exist", template: `${B}/${WRONG}/users`, reason: wrongWhy });

    return out;
  },
};
