import type { DeclarationModule, SheetDeclaration } from "@/kernel/excel/sheet-declaration";
import { BUILDING_SHEET } from "@/areas/core/excel/building.sheet";
import { UNIT_SHEET } from "@/areas/core/excel/unit.sheet";
import { UNIT_TYPE_SHEET } from "@/areas/core/excel/unit-type.sheet";
import {
  BUILDINGS_IMPORTER,
  BUILDINGS_SOURCE,
  UNIT_TYPES_IMPORTER,
  UNIT_TYPES_SOURCE,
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

/**
 * The sheets whose entity belongs to core, imported here so they are present by construction.
 */
const CORE_SHEETS: readonly RegisteredSheet[] = [
  { declaration: BUILDING_SHEET, source: BUILDINGS_SOURCE, importer: BUILDINGS_IMPORTER },
  // Units come after buildings because a unit's sheet names its building, and the person filling it
  // in should export the buildings first to see the names the importer will be matching.
  { declaration: UNIT_SHEET, source: UNITS_SOURCE, importer: UNITS_IMPORTER },
  // The catalogue the units sheet resolves against. Declared after units and filled in before them:
  // a units file naming "2 Bed Deluxe" is rejected until that type exists (ticket 04, deliberately).
  { declaration: UNIT_TYPE_SHEET, source: UNIT_TYPES_SOURCE, importer: UNIT_TYPES_IMPORTER },
];

/**
 * A MODULE'S SHEET CANNOT BE IMPORTED HERE, so it is handed in.
 *
 * `src/architecture/areas.ts`: platform reads kernel and core, and that is all. A Module may read
 * platform; platform may never read a Module. The tenants sheet is pm's, the plots sheet will be
 * sales', the quota basis will be assoc's - so none of them can appear in the list above, and this
 * registry would otherwise have been a core-only engine that stopped at ticket 04.
 *
 * The composition root hands them in (`src/routes/admin/sheets/Sheets.Routes.ts`), which is the one
 * place that may read every area - the same way core is handed the Company's country and the engine
 * is handed billing's allowance check.
 *
 * WHAT MAKES A PORT SAFE HERE, having argued in this very file that a port is not: a registration
 * can be forgotten, and then a drift test enumerates a shorter list and passes. So the test that
 * enumerates the sheets reads the FOLDERS as well - every `*.sheet.ts` under `src/areas/<area>/excel`
 * must be in the list - and it lives in the composition root, where it can load the wiring before
 * it looks. A forgotten registration fails there; it does not go quiet.
 */
const moduleSheets = new Map<string, RegisteredSheet>();

export function registerModuleSheet(entry: RegisteredSheet): void {
  moduleSheets.set(entry.declaration.key, entry);
}

/** For a test that wants the registry as it ships, with nothing handed in. */
export function clearModuleSheets(): void {
  moduleSheets.clear();
}

/** Every sheet the system knows right now: core's, and whatever the root has handed in. */
export function sheets(): readonly RegisteredSheet[] {
  return [...CORE_SHEETS, ...moduleSheets.values()];
}

/** The sheet for a URL key, or null - which the caller answers as a 404. */
export function sheet(key: string | undefined): RegisteredSheet | null {
  if (!key) return null;
  return sheets().find((s) => s.declaration.key === key) ?? null;
}

/** The declarations alone, for the rules that are about shape. Derived, never a second list. */
export function sheetDeclarations(): readonly SheetDeclaration[] {
  return sheets().map((s) => s.declaration);
}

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
