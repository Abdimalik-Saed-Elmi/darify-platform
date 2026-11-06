/**
 * The decided ruled edge, pinned (revision 4a, brief 6). These lists are the DECISION; the lists in
 * ruled-edges.ts are its working copy. The test fails when the two differ, so:
 *
 * - adding a caller to `RULED_EDGES[0].callers`, or a key to `PRE_PORT_PLATFORM_TO_CORE`, fails the
 *   build with a message naming the entry (gaps 4d2 and 4c2 of the independent re-proof);
 * - removing an entry is allowed: delete it from ruled-edges.ts, and the test then tells you to
 *   delete it here too, so it cannot come back later as an "existing" entry.
 *
 * Growing either list here is not a test edit. It is a new decision about the layering, made by an
 * amendment to ADR-019 and ADR-041 (Q4-14), or by Phase 1 task P1-L (docs/plans/PHASE-1-tasks.md).
 *
 * The code check (code-check.ts) exempts an import only when it matches this edge exactly: from
 * platform, to core, through DECIDED_PORT, from a DECIDED_CALLERS file. A second entry in
 * RULED_EDGES exempts nothing.
 *
 * This file imports nothing, so code-check.ts and ruled-edges.ts can both read it.
 */

export const DECIDED_PORT = "src/areas/core/person-identity.port.ts";
export const DECIDED_FROM = "platform";
export const DECIDED_TO = "core";

/** The only files that may ever import the port. May only shrink. */
export const DECIDED_CALLERS: readonly string[] = [
  "src/controller/admin/user/CompanyUsers.Controller.ts",
  "src/controller/global/user/UserController.ts",
  "src/controller/admin/branch/BranchUsers.Controller.ts",
];

/** The 8 platform -> core crossings that predate the port (6 code, 2 schema). May only shrink. */
export const DECIDED_PRE_PORT_PLATFORM_TO_CORE: readonly string[] = [
  "src/controller/admin/setting/CompanyProfileController.ts -> model:Document",
  "src/controller/admin/sms/SmsAdminController.ts -> model:Building",
  "src/controller/admin/user/CompanyUsers.Controller.ts -> model:Building",
  "src/controller/global/company/CompanyController.ts -> model:Document",
  "src/controller/global/settings/SettingsController.ts -> model:Ownership",
  "src/services/communication/communication-report.service.ts -> model:Building",
  "SmsBatch.building -> Building",
  "SmsMessage.building -> Building",
];

/** True only for an import the decided edge permits. */
export function isDecidedEdgeImport(fromArea: string, toArea: string, target: string, file: string): boolean {
  return fromArea === DECIDED_FROM && toArea === DECIDED_TO && target === DECIDED_PORT && DECIDED_CALLERS.includes(file);
}
