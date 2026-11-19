import type { DeclarationModule, SheetDeclaration } from "@/kernel/excel/sheet-declaration";
import { BUILDING_SHEET } from "@/areas/core/excel/building.sheet";

/**
 * EVERY SHEET THE SYSTEM KNOWS HOW TO MAKE (item Z, ticket 01).
 *
 * The registry is platform's because it reads across areas - the Building is core's, the quota basis
 * will be assoc's - and platform may import core while core may not import platform
 * (ADR-020). The declarations themselves stay with their own area.
 *
 * WHY THIS IS A LIST AND NOT A REGISTRATION PORT. The project's usual way of crossing a layer is a
 * port somebody calls at start-up (registerCompanyCountryReader). That would work, and it would also
 * mean the drift test can only see the declarations that something happened to have loaded: forget
 * the registration and the test enumerates an empty list and passes. This list is imported, so the
 * declarations are there by construction, and `sheet-registry.test.ts` reads the FOLDERS as well and
 * fails if a declaration file exists that is not in this list. That is the difference between a test
 * that checks the work and a test that reports success without having done any.
 */
export const SHEET_DECLARATIONS: readonly SheetDeclaration[] = [BUILDING_SHEET];

/** The declaration for a URL key, or null - which the caller answers as a 404. */
export function sheetDeclaration(key: string | undefined): SheetDeclaration | null {
  if (!key) return null;
  return SHEET_DECLARATIONS.find((d) => d.key === key) ?? null;
}

/**
 * The switched Modules a request for this sheet must pass, for `requireModulesFrom`.
 *
 * An unknown key answers no Modules, so an unknown sheet is a 404 from the handler rather than a
 * refusal that tells an outsider which Modules exist.
 */
export function modulesForSheet(key: string | undefined): readonly DeclarationModule[] {
  const declaration = sheetDeclaration(key);
  return declaration?.module ? [declaration.module] : [];
}
