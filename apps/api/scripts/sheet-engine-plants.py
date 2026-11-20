"""Every guard the Excel engine rests on, proved able to fail.

One plant per guard: break the thing, run the one test file that should notice, restore the file byte
for byte. A guard that has never failed is a claim, not a guard - and this project has already paid
seven times for results that looked exactly like success and meant nothing.
"""
import hashlib
import io
import os
import subprocess
import sys

ROOT = r"C:\dev\sukaan-wt\b23-excel"

ROUTE = "src/routes/admin/sheets/sheets.route.test.ts"
ROWS = "src/areas/core/excel/building.rows.test.ts"
IMP = "src/areas/core/excel/building.import.test.ts"
REG = "src/areas/platform/excel/sheet-registry.test.ts"  # the registry's own mechanics only
SRC = "src/areas/platform/excel/sheet-sources.test.ts"
PORT = "src/areas/platform/excel/sheet-allowance-port.test.ts"
DECL = "src/kernel/excel/sheet-declaration.test.ts"
READ = "src/kernel/excel/read-rows.test.ts"
WB = "src/kernel/excel/workbook.test.ts"
SVC = "src/areas/core/building-create.service.test.ts"
U_IMP = "src/areas/core/excel/unit.import.test.ts"
U_ROWS = "src/areas/core/excel/unit.rows.test.ts"
T_IMP = "src/areas/pm/excel/tenant.import.test.ts"
T_ROWS = "src/areas/pm/excel/tenant.rows.test.ts"
UT = "src/areas/core/excel/unit-type.test.ts"
RULES = "src/routes/admin/sheets/sheet-rules.test.ts"

SHEET = "src/areas/core/excel/building.sheet.ts"
ROWS_SRC = "src/areas/core/excel/building.rows.ts"
IMP_SRC = "src/areas/core/excel/building.import.ts"
REG_SRC = "src/areas/platform/excel/sheet-registry.ts"
SRC_SRC = "src/areas/platform/excel/sheet-sources.ts"
PORT_SRC = "src/areas/platform/excel/sheet-allowance-port.ts"
CTRL = "src/areas/platform/excel/sheet-import.controller.ts"
ROUTES = "src/routes/admin/sheets/Sheets.Routes.ts"
DECL_SRC = "src/kernel/excel/sheet-declaration.ts"
READ_SRC = "src/kernel/excel/read-rows.ts"
WB_SRC = "src/kernel/excel/workbook.ts"
U_SHEET = "src/areas/core/excel/unit.sheet.ts"
U_IMP_SRC = "src/areas/core/excel/unit.import.ts"
U_ROWS_SRC = "src/areas/core/excel/unit.rows.ts"
SOURCES = "src/areas/platform/excel/sheet-sources.ts"
T_SHEET = "src/areas/pm/excel/tenant.sheet.ts"
T_IMP_SRC = "src/areas/pm/excel/tenant.import.ts"
T_ROWS_SRC = "src/areas/pm/excel/tenant.rows.ts"
UT_SHEET = "src/areas/core/excel/unit-type.sheet.ts"
UT_IMP_SRC = "src/areas/core/excel/unit-type.import.ts"
O_IMP = "src/areas/pm/excel/ownership.import.test.ts"
O_ROWS = "src/areas/pm/excel/ownership.rows.test.ts"
O_SHEET = "src/areas/pm/excel/ownership.sheet.ts"
O_IMP_SRC = "src/areas/pm/excel/ownership.import.ts"
O_ROWS_SRC = "src/areas/pm/excel/ownership.rows.ts"
O_REG_SRC = "src/areas/pm/excel/ownership.registration.ts"
# Ticket 06 moved resolveName out of the units import into the kernel, because a second sheet
# needed it. Two ticket-04 plants were anchored in the old file and the runner reported them as
# COULD NOT PLANT rather than as passes - which is the whole reason it checks the anchor count.
RESOLVE_SRC = "src/kernel/excel/resolve-name.ts"
OW = "src/areas/pm/excel/owner.import.test.ts"
OW_ROWS = "src/areas/pm/excel/owner.rows.test.ts"
OW_SVC = "src/areas/pm/owner-create.service.test.ts"
OW_SHEET = "src/areas/pm/excel/owner.sheet.ts"
OW_IMP_SRC = "src/areas/pm/excel/owner.import.ts"
OW_ROWS_SRC = "src/areas/pm/excel/owner.rows.ts"
OW_SVC_SRC = "src/areas/pm/owner-create.service.ts"
DECL_SRC2 = "src/kernel/excel/sheet-declaration.ts"
# Ticket 06's remainder: a company's own administrator sending the invitation. Not a sheet, but the
# sheet is what creates the logins this route is for, and these guards decide whose password a
# request may set - so they are proved able to fail here with the rest of the ticket.
INV_SRC = "src/areas/platform/onboarding/invitation-dispatch.service.ts"
INV = "src/areas/platform/onboarding/invitation-dispatch.service.test.ts"
INV_CTRL_SRC = "src/controller/admin/owner/OwnerInviteController.ts"
INV_ROUTE = "src/routes/admin/owner/owner-invite.route.test.ts"
INV_GLOBAL_SRC = "src/controller/global/user/UserInvitationController.ts"
INV_GLOBAL = "src/controller/global/user/UserInvitationController.test.ts"
OWNER_ROUTES = "src/routes/admin/owner/Owner.Routes.ts"
# The owner ruled on question 5 (21 Nov 2026): an administrator does not type an owner's password.
# The guard lives in the company users screen, not the engine - but the owners SHEET is what creates
# the logins it protects, and the invitation is the replacement it points at, so it is proved able to
# fail here with the rest of ticket 06.
CU_SRC = "src/controller/admin/user/CompanyUsers.Controller.ts"
OWN_PW = "src/routes/admin/user/owner-password.route.test.ts"

PLANTS = [
    ("the registry forgets a sheet that exists on disk", REG_SRC,
     "  { declaration: BUILDING_SHEET, source: BUILDINGS_SOURCE, importer: BUILDINGS_IMPORTER },\n",
     "", RULES),

    ("an import column is marked as money", SHEET,
     '      help: "A whole number, or blank.",\n      example: 8,',
     '      help: "A whole number, or blank.",\n      money: true,\n      example: 8,', RULES),

    ("an import column READS like money and nobody marked it", SHEET,
     '    {\n      header: "Code",',
     '    {\n      header: "Monthly rent",\n      field: "monthlyRent",\n      kind: "decimal",\n      help: "",\n    },\n    {\n      header: "Code",', RULES),

    ("an id column appears on the template", SHEET,
     '  columns: [\n    {\n      header: "Building name",',
     '  columns: [\n    {\n      header: "Id",\n      field: "id",\n      kind: "text",\n      help: "",\n    },\n    {\n      header: "Building name",', RULES),

    ("a sheet goes behind a Module with no gate on the route", SHEET,
     "  module: null,", '  module: "assoc",', RULES),

    ("a sheet is registered with a hollow source", REG_SRC,
     "source: BUILDINGS_SOURCE", "source: null as never", RULES),

    ("a declared column names a field the Building model does not have", SHEET,
     '    {\n      header: "Code",',
     '    {\n      header: "Lift",\n      field: "hasLift",\n      kind: "text",\n      help: "",\n    },\n    {\n      header: "Code",', ROWS),

    ("an empty cell in the middle of a row collapses the row", WB_SRC,
     "    const cells: CellValue[] = [];\n    for (let i = 1; i < values.length; i += 1) cells.push(readCell(values[i]));",
     "    const cells: CellValue[] = values.slice(1).map((v) => readCell(v));", WB),

    ("the export read stops asking for addressId", ROWS_SRC,
     "    omit: BUILDING_ADDRESS_ID_OMIT,\n", "", ROWS),

    ("the excluded units stop reaching the row reader", ROWS_SRC,
     "      ...(excludeUnitIds.length ? { id: { notIn: [...excludeUnitIds] } } : {}),\n", "", ROWS),

    ("the whole-file rule is switched off", CTRL,
     "    if (report.rejected > 0 || planned.planned.allowance) {",
     "    if (false && (report.rejected > 0 || planned.planned.allowance)) {", ROUTE),

    ("create-only is switched off", IMP_SRC,
     "      if (already) {", "      if (false && already) {", IMP),

    ("two rows of one file may claim the same name", IMP_SRC,
     "      if (firstRow !== undefined) {", "      if (false && firstRow !== undefined) {", IMP),

    ("the form's own schema stops being consulted", IMP_SRC,
     "    const parsed = buildingCreateSchema.safeParse(bodyFromValues(row.values));",
     "    const parsed = { success: true as const, data: bodyFromValues(row.values) as never };", IMP),

    ("the plan allowance port fails OPEN when unwired", PORT_SRC,
     "  if (!checker) {", "  if (!checker) return null;\n  if (false) {", PORT),

    ("a missing required column validates the rows anyway", READ_SRC,
     "  if (missingRequired.length) {", "  if (false && missingRequired.length) {", READ),

    ("two file columns feeding one declared column are allowed through", READ_SRC,
     "  if (contested) {", "  if (false && contested) {", READ),

    ("the import run is never recorded", CTRL,
     "  const actor = who(req);\n  if (!actor?.id) {", "  const actor = who(req);\n  if (true || !actor?.id) {", ROUTE),

    ("the audit entry for a created record is skipped", CTRL,
     "    for (const record of created) {", "    for (const record of [] as typeof created) {", ROUTE),

    ("the export route loses the scope middleware", ROUTES,
     'router.get("/:key/export.xlsx", withSheetScope, getSheetExport);',
     'router.get("/:key/export.xlsx", getSheetExport);', ROUTE),

    # Re-anchored when the cap became per-sheet (ticket 06 second half): the line now reads
    # ${maxRows}, which is this sheet's own limit or the engine's.
    ("the row cap stops being said in the instructions", DECL_SRC,
     "    [`One file may carry up to ${maxRows} rows. If you have more than that, split the file`],",
     '    ["One file may carry a sensible number of rows."],', DECL),

    ("a second place starts creating Buildings without the service", IMP_SRC,
     "export async function createPlannedBuildings(",
     "export async function somethingElse(companyId: string) {\n  return prisma.building.create({ data: { companyId } as never });\n}\n\nexport async function createPlannedBuildings(", SVC),

    # ----------------------------------------------------------------- ticket 04: units
    ("a building name that resolves to nothing is attached to the first building anyway", U_IMP_SRC,
     '      const resolved = resolveName(typedBuilding, buildingCandidates, "building");',
     '      const resolved = { ok: true as const, candidate: buildingCandidates[0] ?? { id: "x", name: "x" } };',
     U_IMP),

    ("a unit type nobody has is invented instead of refused", U_IMP_SRC,
     '      const resolved = resolveName(typedType, typeCandidates, "unit type");',
     '      const resolved = { ok: true as const, candidate: { id: "x", name: typedType } };',
     U_IMP),

    ("near matches stop seeing a typo, which is what they exist for", RESOLVE_SRC,
     "      const allowed = Math.min(key.length, other.length) >= 5 ? 2 : 1;\n      return editDistanceWithin(key, other, allowed);",
     "      return false;",
     U_IMP),

    ("two buildings of one name are guessed between rather than refused", RESOLVE_SRC,
     "  if (exact.length > 1) {", "  if (false && exact.length > 1) {", U_IMP),

    ("the building's floor count stops applying to its units", U_IMP_SRC,
     "      const refusal = floorRefusal(parsed.data.floorNumber, floorsOf.get(building.id) ?? null);",
     "      const refusal = null;", U_IMP),

    ("create-only is switched off for units", U_IMP_SRC,
     "      if (already !== undefined) {", "      if (false && already !== undefined) {", U_IMP),

    ("a unit number clashes across the whole company instead of within its building", U_IMP_SRC,
     "      const key = `${building.id}|${nameKey(parsed.data.unitNumber)}`;",
     "      const key = `${nameKey(parsed.data.unitNumber)}`;", U_IMP),

    ("the export prints the building's id instead of its name", U_ROWS_SRC,
     "  building: (u) => text(u.building?.name),", "  building: (u) => text(u.id),", U_ROWS),

    ("the units export stops excluding deleted units", U_ROWS_SRC,
     "    companyId,\n    isDeleted: false,", "    companyId,", U_ROWS),

    # Anchored on the end of UNITS' own comment: "allowanceResource: null" alone stopped being
    # unique the moment unit types were registered, so the plant could not be placed at all - which
    # the suite reported as a hole rather than as a pass, correctly.
    ("units start being counted against the plan", SOURCES,
     "   */\n  allowanceResource: null,", '   */\n  allowanceResource: "buildings",', ROUTE),

    ("a money column is added to the units sheet", U_SHEET,
     '    {\n      header: "Rooms",',
     '    {\n      header: "Monthly rent",\n      field: "monthlyRent",\n      kind: "decimal",\n      help: "",\n    },\n    {\n      header: "Rooms",',
     RULES),

    # ----------------------------------------------------------------- ticket 05: tenants
    ("a Module's sheet is never handed to the registry, so no rule here checks it", ROUTES,
     "registerModuleSheet({ declaration: TENANT_SHEET, source: TENANT_SOURCE, importer: TENANT_IMPORTER });",
     "", RULES),

    ("the phone a tenant already has stops being a clash", T_IMP_SRC,
     "        if (already !== undefined) {\n          reasons.push(\n            `${already || \"Somebody\"} already has the phone number",
     "        if (false && already !== undefined) {\n          reasons.push(\n            `${already || \"Somebody\"} already has the phone number",
     T_IMP),

    ("a phoneless row stops being matched at all, so one file imported twice doubles everybody", T_IMP_SRC,
     "        const already = namesWithoutPhone.get(key);",
     "        const already = undefined as string | undefined;", T_IMP),

    ("a phoneless row is matched on NAME ALONE, refusing two real people who share one", T_IMP_SRC,
     "    if (digits) byPhone.set(digits, name);\n    else if (name.trim()) namesWithoutPhone.set(nameKey(name), name);",
     "    if (digits) byPhone.set(digits, name);\n    if (name.trim()) namesWithoutPhone.set(nameKey(name), name);",
     T_IMP),

    ("the form's own schema stops judging a tenant row", T_IMP_SRC,
     "    const parsed = tenantCreateSchema.safeParse(bodyFromValues(row.values));",
     "    const parsed = { success: true as const, data: bodyFromValues(row.values) as never };", T_IMP),

    ("the dialog's own headings stop matching, so files people already have are rejected", T_SHEET,
     'aliases: ["id number", "id no", "idnumber"],', 'aliases: ["idnumber"],', T_IMP),

    ("a date of birth is written as a stringified timestamp instead of a date", DECL_SRC2,
     "    if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;",
     "    if (raw instanceof Date) return String(raw);", T_ROWS),

    ("a lease filter the export cannot honour is accepted and silently ignored", T_ROWS_SRC,
     '  const unsupported = ["buildingId", "unitId", "leaseStatus"].filter((k) => q[k] !== undefined && q[k] !== "");',
     "  const unsupported: string[] = [];", T_ROWS),

    # ------------------------------------------------------ ticket 07: unit types
    ("the service charge rate becomes an importable column", UT_SHEET,
     '    // ----- export only -----',
     '    {\n      header: "Service charge rate",\n      field: "serviceChargeRate",\n      kind: "decimal",\n      help: "",\n    },\n    // ----- export only -----',
     RULES),

    ("a rate reaches the record even though no column offers one", UT_IMP_SRC,
     "          ? unitTypeFieldsFromCreateBody({ ...parsed.data, serviceChargeRate: null })",
     "          ? unitTypeFieldsFromCreateBody({ ...parsed.data, serviceChargeRate: 25 })", UT),

    ("create-only is switched off for the catalogue", UT_IMP_SRC,
     "      if (already !== undefined) {", "      if (false && already !== undefined) {", UT),

    ("two rows of one file may claim the same type name", UT_IMP_SRC,
     "      if (firstRow !== undefined) {", "      if (false && firstRow !== undefined) {", UT),

    ("the form's own schema stops judging a unit type row", UT_IMP_SRC,
     "    const parsed = unitTypeCreateSchema.safeParse(bodyFromValues(row.values));",
     "    const parsed = { success: true as const, data: bodyFromValues(row.values) as never };", UT),

    # ------------------------------------------------------ ticket 06: unit owners
    ("a unit that already has an owner may be given another one", O_IMP_SRC,
     "    if (unit && active.length) {", "    if (false && unit && active.length) {", O_IMP),

    ("an earlier owner's time may be overlapped", O_IMP_SRC,
     "    if (unit && startDate && !active.length) {",
     "    if (false && unit && startDate && !active.length) {", O_IMP),

    ("a unit may be owned from a day in the future", O_IMP_SRC,
     "    if (startDate && startDate.getTime() > today.getTime()) {",
     "    if (false && startDate && startDate.getTime() > today.getTime()) {", O_IMP),

    ("two rows of one file may claim the same unit", O_IMP_SRC,
     "      if (firstRow !== undefined) {", "      if (false && firstRow !== undefined) {", O_IMP),

    ("any login will do, not only an owner's", O_IMP_SRC,
     "  const owners = people.filter((p) => p.role === OWNER_ROLE);",
     "  const owners = people;", O_IMP),

    ("the login lookup stops being scoped to the company", O_IMP_SRC,
     "      where: { companyId, isDeleted: false },\n      select: { id: true, name: true, email: true, role: true },",
     "      where: { isDeleted: false },\n      select: { id: true, name: true, email: true, role: true },", O_IMP),

    ("a row nobody filled in becomes a rejection, so the exported file cannot be uploaded back", O_IMP_SRC,
     "    if (!typedEmail && !typedDate) {\n      return { rowNumber: row.rowNumber, cells: row.cells, reasons, create: null };\n    }",
     "    if (false) {\n      return { rowNumber: row.rowNumber, cells: row.cells, reasons, create: null };\n    }", O_IMP),

    ("the assignment form's own schema stops judging a row", O_IMP_SRC,
     "      const parsed = unitAssignmentUpsertSchema.safeParse({ ownerId, startDate });",
     "      const parsed = { success: true as const, data: { ownerId, startDate } };", O_IMP),

    ("the sheet offers to END an ownership", O_SHEET,
     '      header: "Owned until",\n      field: "endDate",\n      kind: "date",\n      exportOnly: true,',
     '      header: "Owned until",\n      field: "endDate",\n      kind: "date",', O_ROWS),

    ("the export stops being scoped to the company", O_ROWS_SRC,
     "  const where: Prisma.UnitWhereInput = {\n    companyId,\n    isDeleted: false,",
     "  const where: Prisma.UnitWhereInput = {\n    isDeleted: false,", O_ROWS),

    ("a unit with nobody against it is left out of the file", O_ROWS_SRC,
     "    if (mine.length === 0) {\n      // The row the file exists for: a unit with nobody against it, waiting for an email and a date.",
     "    if (mine.length === 0) {\n      continue;\n      // The row the file exists for: a unit with nobody against it, waiting for an email and a date.", O_ROWS),

    ("unassignedOnly hands back the units that DO have an owner", O_ROWS_SRC,
     "    ...(filters.unassignedOnly ? { ownerships: { none: ACTIVE_OWNERSHIP } } : {}),",
     "    ...(filters.unassignedOnly ? { ownerships: { some: ACTIVE_OWNERSHIP } } : {}),", O_ROWS),

    ("a manager's excluded units are dropped on the way through the port", O_REG_SRC,
     "      ...(scope.excludeUnitIds ? { excludeUnitIds: scope.excludeUnitIds } : {}),",
     "", O_ROWS),

    # --------------------------- ticket 06, after the reviews of 20 November
    ("create-only goes back to being a read taken before the transaction", O_IMP_SRC,
     "      if (taken) throw new UnitOwnerTakenError(unitNumber);",
     "      if (false && taken) throw new UnitOwnerTakenError(unitNumber);", O_IMP),

    ("a jointly owned unit names one owner again, whichever was read last", O_IMP_SRC,
     "    if (o.isActive) activeOf.set(o.unitId, [...(activeOf.get(o.unitId) ?? []), o]);",
     "    if (o.isActive) activeOf.set(o.unitId, [o]);", O_IMP),

    ("a period of no length is a clash again", O_IMP_SRC,
     "          (o.endDate.getTime() > o.startDate.getTime() && o.endDate.getTime() > startDate.getTime()),",
     "          o.endDate.getTime() > startDate.getTime(),", O_IMP),

    ("an owner recorded LATER is told to use a date after it ended, which they cannot do", O_IMP_SRC,
     "      if (clash && clash.startDate.getTime() <= startDate.getTime()) {",
     "      if (clash) {", O_IMP),

    ("the unit owners export obeys a building outside the caller's list", O_ROWS_SRC,
     "    where.buildingId = scoped && !scoped.includes(filters.buildingId) ? { in: [] } : filters.buildingId;",
     "    where.buildingId = filters.buildingId;", O_ROWS),

    ("the units export obeys a building outside the manager's list", U_ROWS_SRC,
     "    where.buildingId = scoped && !scoped.includes(filters.buildingId) ? { in: [] } : filters.buildingId;",
     "    where.buildingId = filters.buildingId;", U_ROWS),

    # ------------------------------------------- ticket 06 second half: owners (the people)
    ("a password already hashed is hashed a second time, locking the owner out", OW_SVC_SRC,
     "  const password = options.passwordIsHashed ? options.password : await bcrypt.hash(options.password, 10);",
     "  const password = await bcrypt.hash(options.password, 10);", OW_SVC),

    ("an owner's password is stored as it was given rather than hashed", OW_SVC_SRC,
     "      password,\n      role: UserRole.PROPERTY_OWNER,",
     "      password: options.password,\n      role: UserRole.PROPERTY_OWNER,", OW_SVC),

    ("an owner login is created with no Person", OW_SVC_SRC,
     "  await syncOwnerPerson(db, (user as { id: string }).id);", "", OW_SVC),

    ("a created owner is not a PROPERTY_OWNER at all", OW_SVC_SRC,
     "      role: UserRole.PROPERTY_OWNER,", "      role: UserRole.TENANT,", OW_SVC),

    ("the email check goes back to being case-sensitive", OW_SVC_SRC,
     '    where: { OR: emails.map((email) => ({ email: { equals: email, mode: "insensitive" as const } })) },',
     "    where: { email: { in: [...emails] } },", OW),

    ("create-only is switched off for owners", OW_IMP_SRC,
     "    if (already) {", "    if (false && already) {", OW),

    ("two rows of one file may claim the same email address", OW_IMP_SRC,
     "    if (firstRow !== undefined) {", "    if (false && firstRow !== undefined) {", OW),

    ("the refusal for another company's address says what it is", OW_IMP_SRC,
     '          `${headerFor("email")}: "${parsed.data.email}" cannot be used - that address already belongs to a ` +',
     '          `${headerFor("email")}: "${parsed.data.email}" belongs to an owner of another company - ` +',
     OW),

    ("the form's own schema stops judging an owner row", OW_IMP_SRC,
     "  const parsedRows = read.rows.map((row) => ({ row, parsed: sheetSchema.safeParse(bodyFromValues(row.values)) }));",
     "  const parsedRows = read.rows.map((row) => ({ row, parsed: { success: true as const, data: bodyFromValues(row.values) as never } }));",
     OW),

    ("a Password column is offered on the owners sheet", OW_SHEET,
     "    // ----- export only -----",
     '    {\n      header: "Password",\n      field: "password",\n      kind: "text",\n      help: "",\n    },\n    // ----- export only -----',
     OW_ROWS),

    # DELETED, and why: this plant added `password: true` to the owners export's SELECT and the suite
    # reported a HOLE. It was the plant that was wrong. The file's cells are built from
    # `OWNER_SHEET.columns` over an explicitly constructed five-field row, so nothing the query
    # selects can reach a cell - the leak would need a password COLUMN, which the plant above it
    # covers and which is caught. A plant that proves a guard unnecessary is worth recording as that
    # rather than contriving a different break to keep the number round.

    ("another company's owners appear in the file", OW_ROWS_SRC,
     "    companyId,\n    role: UserRole.PROPERTY_OWNER,", "    role: UserRole.PROPERTY_OWNER,", OW_ROWS),

    ("a tenant login counts as an owner", OW_ROWS_SRC,
     "    role: UserRole.PROPERTY_OWNER,\n    isDeleted: false,", "    isDeleted: false,", OW_ROWS),

    ("the sheet's own smaller row cap is ignored and the engine's is used", CTRL,
     "  const read = await readDeclaredRows(loaded.declaration, loaded.file.buffer, {\n    maxRows: maxRowsFor(loaded.declaration),\n  });",
     "  const read = await readDeclaredRows(loaded.declaration, loaded.file.buffer);", ROUTE),

    ("the instructions state the engine's cap rather than the sheet's", DECL_SRC,
     "  const maxRows = maxRowsFor(declaration);", "  const maxRows = MAX_IMPORT_ROWS;", ROUTE),

    ("the fake's exact match goes back to ignoring mode: insensitive, hiding the case bug", "src/test-support/fake-prisma.ts",
     "    return value.toLowerCase() === arg.toLowerCase();", "    return value === arg;", OW),

    # ------------------------------------- ticket 06's remainder: sending the invitation
    ("an administrator may invite any company's owner", INV_CTRL_SRC,
     "      where: { id: ownerId, companyId, role: UserRole.PROPERTY_OWNER, isDeleted: false },",
     "      where: { id: ownerId, role: UserRole.PROPERTY_OWNER, isDeleted: false },", INV_ROUTE),

    ("the invitation stops being limited to owners, so a colleague's login can be invited", INV_CTRL_SRC,
     "      where: { id: ownerId, companyId, role: UserRole.PROPERTY_OWNER, isDeleted: false },",
     "      where: { id: ownerId, companyId, isDeleted: false },", INV_ROUTE),

    ("a deleted owner can be invited", INV_CTRL_SRC,
     "      where: { id: ownerId, companyId, role: UserRole.PROPERTY_OWNER, isDeleted: false },",
     "      where: { id: ownerId, companyId, role: UserRole.PROPERTY_OWNER },", INV_ROUTE),

    ("a switched-off login is invited to a door that will not open", INV_CTRL_SRC,
     "    if (!owner.isActive) {", "    if (!owner.isActive && false) {", INV_ROUTE),

    # THREE PLANTS DELETED HERE, and why. They proved a rule that no longer exists: the company
    # route withheld the invitation link from an administrator whenever the invited owner had signed
    # in before. A review showed the premise false - PUT /admin/users/:userId sets a PROPERTY_OWNER's
    # password outright from behind the same authorize(ADMIN), and also rewrites their e-mail - so the
    # rule restrained a caller with two simpler ways round it, while costing an honest office the one
    # case it would have been used in. The rule came out; its plants came out with it. What replaced
    # them is the plant below, which is the whole of the behaviour now: the link comes back when, and
    # only when, the e-mail did not. The account is in invitation-dispatch.service.ts.
    #   was: "an administrator is handed the link for an owner who has signed in before"
    #   was: "the hand-over rule forgets to ask whether the login has ever been used"
    #   was: "platform staff lose the link they have had since phase 6, and onboarding stops"

    ("the audit row stops saying which company sent the invitation", INV_CTRL_SRC,
     "      companyId,\n      companyName: company?.name ?? undefined,",
     "      companyName: company?.name ?? undefined,", INV_ROUTE),

    ("the link comes back even though the e-mail carried it", INV_SRC,
     "    link: emailSent ? null : getInvitationUrl(invitation.token),",
     "    link: getInvitationUrl(invitation.token),", INV),

    ("the link stops coming back when the e-mail failed, so nobody can ever sign in", INV_SRC,
     "    link: emailSent ? null : getInvitationUrl(invitation.token),",
     "    link: null,", INV_GLOBAL),

    ("the platform route stops saying which company an invitation was for, hiding it from that company", INV_GLOBAL_SRC,
     "      companyId: user.companyId ?? undefined,\n      companyName: company?.name ?? undefined,",
     "      companyName: company?.name ?? undefined,", INV_GLOBAL),


    ("the route is never mounted, so no owner can be invited at all", OWNER_ROUTES,
     'router.post("/:ownerId/invite", inviteOwnerToSetPassword);\n', "", INV_ROUTE),

    ("a route builds the password-setting link itself, going around the hand-over rule", INV_CTRL_SRC,
     'import { answerRequestFault } from "@/lib/request-fault";',
     'import { answerRequestFault } from "@/lib/request-fault";\n'
     'import { getInvitationUrl } from "@/services/integration/platform-email-template.service";\n'
     '\n'
     '/** The hazard this plant stands for: a link built here answers nobody to the rule. */\n'
     'const linkFor = (token: string) => getInvitationUrl(token);\n'
     'void linkFor;',
     INV),
    # ---- the owner-password narrowing (question 5, 21 Nov 2026) ----

    ("a company administrator can type a property owner's password again", CU_SRC,
     "    if (await rejectOwnerPasswordSet(req, res, user, nextRole, password)) return;\n\n",
     "", OWN_PW),

    ("the rule reads only the role being assigned, so one call can demote an owner and set it", CU_SRC,
     "  if (target.role !== UserRole.PROPERTY_OWNER && nextRole !== UserRole.PROPERTY_OWNER) return false;",
     "  if (nextRole !== UserRole.PROPERTY_OWNER) return false;", OWN_PW),

    ("the rule reads only the role the login has, so one call can promote and set it", CU_SRC,
     "  if (target.role !== UserRole.PROPERTY_OWNER && nextRole !== UserRole.PROPERTY_OWNER) return false;",
     "  if (target.role !== UserRole.PROPERTY_OWNER) return false;", OWN_PW),

    ("the rule refuses everybody's password, not just an owner's", CU_SRC,
     "  if (target.role !== UserRole.PROPERTY_OWNER && nextRole !== UserRole.PROPERTY_OWNER) return false;",
     "  if (false) return false;", OWN_PW),

    ("the refusal answers 403 and lets the write happen anyway", CU_SRC,
     "  res.status(403).json(OWNER_PASSWORD_FORBIDDEN);\n  return true;",
     "  res.status(403).json(OWNER_PASSWORD_FORBIDDEN);\n  return false;", OWN_PW),

    ("the refusal arrives as an ordinary bad request", CU_SRC,
     "  res.status(403).json(OWNER_PASSWORD_FORBIDDEN);",
     "  res.status(400).json(OWNER_PASSWORD_FORBIDDEN);", OWN_PW),

    ("a short password for an owner is answered as a length complaint, which says a longer one would work", CU_SRC,
     "  if (!password) return false;",
     "  if (!password || String(password).length < 8) return false;", OWN_PW),

    ("the refusal stops reaching the audit log, which is the log the owner reads", CU_SRC,
     "  await createAuditLog({\n    action: \"REFUSED\",", "  await Promise.resolve({\n    action: \"REFUSED\",", OWN_PW),

    # NO PLANT FOR THE GUARD'S POSITION, and why. Two reviews found it below the e-mail-uniqueness
    # query, where `{ email: <taken>, password }` on an owner was answered "Email already in use".
    # The fix moves the call ~140 lines up; a plant is ONE substitution in one place, so it cannot
    # express a move, and faking it with a condition the helper cannot see would plant a defect the
    # product could not have. What holds the position is the case "refuses an owner's password before
    # it checks whether the e-mail is free", and that case was proved both ways by hand: the guard was
    # put back below the e-mail check, the case failed with 400 "Email already in use", and the file
    # was restored. Recorded here rather than left as a green case nobody has ever seen fail - the
    # same reasoning as the fictional-role case, which is a case and not a plant for its own reason.
    ("a refused takeover attempt leaves no trace, which was the owner's whole objection", CU_SRC,
     "  logger.warn(\"Refused a password write on a property owner\", {\n    ownerId: target.id,",
     "  logger.info(\"Refused a password write on a property owner\", {\n    ownerId: target.id,", OWN_PW),

]


def sha(p):
    with open(p, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def run(test):
    r = subprocess.run(
        ["npx.cmd", "vitest", "run", test, "--reporter=dot"],
        cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", shell=False,
    )
    return r.returncode


print("baseline - a plant proves nothing against a gate that is already red:")
for t in sorted({p[4] for p in PLANTS}):
    code = run(t)
    print("  %-56s %s" % (t, "GREEN" if code == 0 else "NOT GREEN"))
    if code != 0:
        sys.exit(2)

results = []
for name, rel, old, new, test in PLANTS:
    p = os.path.join(ROOT, rel)
    before = sha(p)
    text = io.open(p, encoding="utf-8", newline="").read()
    nl = "\r\n" if "\r\n" in text else "\n"
    o, w = old.replace("\n", nl), new.replace("\n", nl)
    n = text.count(o)
    if n != 1:
        results.append((name, "COULD NOT PLANT", "anchor matched %d times in %s" % (n, rel)))
        continue
    io.open(p, "w", encoding="utf-8", newline="").write(text.replace(o, w))
    try:
        if sha(p) == before:
            results.append((name, "COULD NOT PLANT", "bytes unchanged"))
            continue
        results.append((name, "CAUGHT" if run(test) != 0 else "**HOLE**", test))
    finally:
        io.open(p, "w", encoding="utf-8", newline="").write(text)
        assert sha(p) == before, "RESTORE FAILED for %s" % rel

print()
width = max(len(r[0]) for r in results)
for name, verdict, detail in results:
    print("%-9s %-*s  %s" % (verdict, width, name, detail))
bad = [r for r in results if r[1] != "CAUGHT"]
print("\n%d of %d caught; all files restored byte-identical" % (len(results) - len(bad), len(results)))
sys.exit(1 if bad else 0)
