import type { DeclarationModule, SheetDeclaration } from "@/kernel/excel/sheet-declaration";
import { BUILDING_SHEET } from "@/areas/core/excel/building.sheet";
import { UNIT_SHEET } from "@/areas/core/excel/unit.sheet";
import {
  BUILDINGS_IMPORTER,
  BUILDINGS_SOURCE,
  UNITS_IMPORTER,
  UNITS_SOURCE,
  type SheetImporter,
  type SheetSource,
} from "./sheet-sources";

/**
 * EVERY SHEET THE SYSTEM KNOWS, IN ONE LIST (item Z, ticket 01).
 *
 * The registry is platform's because it reads across areas - the Building is core's, the quota basis
 * will be assoc's - and platform may read core while core may not read platform: that direction is
 * ADR-019's, through `src/architecture/areas.ts`. The declarations themselves stay with their own
 * area.
 *
 * ONE ENTRY PER SHEET, carrying all three parts. There were three parallel lists - declarations,
 * sources, importers - each keyed by the bare string "buildings", with three identical finders;
 * adding a sheet meant four edits and forgetting one of them failed quietly. A review called it, and
 * the key now lives once, on the declaration.
 *
 * WHY THIS IS A LIST AND NOT A REGISTRATION PORT. The project's usual way of crossing a layer is a
 * port somebody calls at start-up (`registerCompanyCountryReader`). That would work, and it would
 * also mean the drift tests can only see the sheets something happened to have loaded: forget the
 * registration and the test enumerates an empty list and passes. This list is imported, so the
 * sheets are there by construction, and `sheet-registry.test.ts` reads the FOLDERS as well and fails
 * if a declaration file exists that is not in this list. That is the difference between a test that
 * checks the work and a test that reports success without having done any.
 */
export interface RegisteredSheet {
  declaration: SheetDeclaration;
  /** How its rows are read for an export. */
  source: SheetSource;
  /** How a file of its rows is planned, committed and recorded. */
  importer: SheetImporter;
}

export const SHEETS: readonly RegisteredSheet[] = [
  { declaration: BUILDING_SHEET, source: BUILDINGS_SOURCE, importer: BUILDINGS_IMPORTER },
  // Units come after buildings because a unit's sheet names its building, and the person filling it
  // in should export the buildings first to see the names the importer will be matching.
  { declaration: UNIT_SHEET, source: UNITS_SOURCE, importer: UNITS_IMPORTER },
];

/** The sheet for a URL key, or null - which the caller answers as a 404. */
export function sheet(key: string | undefined): RegisteredSheet | null {
  if (!key) return null;
  return SHEETS.find((s) => s.declaration.key === key) ?? null;
}

/** The declarations alone, for the rules that are about shape. Derived, never a second list. */
export const SHEET_DECLARATIONS: readonly SheetDeclaration[] = SHEETS.map((s) => s.declaration);

export function sheetDeclaration(key: string | undefined): SheetDeclaration | null {
  return sheet(key)?.declaration ?? null;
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
