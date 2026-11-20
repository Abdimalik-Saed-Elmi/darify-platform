import type { SheetDeclaration } from "@/kernel/excel/sheet-declaration";

/**
 * THE UNITS COLUMN DECLARATION (item Z, ticket 04).
 *
 * Core owns the Unit, so its declaration lives here, and the columns are the ones `unitCreateSchema`
 * already accepts - the import must not be able to set a field the form cannot, or the sheet becomes
 * the back door.
 *
 * A UNIT IS THE FIRST SHEET THAT POINTS AT SOMETHING ELSE. It belongs to a Building and may have a
 * Unit Type, and the person filling the sheet knows those by the names they use - "Block B",
 * "2 Bed Deluxe" - not by ids they have never seen. So both are `reference` columns, resolved by
 * name, and a name that resolves to nothing or to two things is a row reason naming the near
 * matches rather than a silent null (`unit.import.ts`).
 *
 * NO OCCUPANCY COLUMN, which is a decision and not an omission. A Unit's occupancy is derived from
 * its leases by `src/utils/occupancy.ts`, which is mapped to `pm` - core may not read it. The
 * alternative was to export `Unit.status`, the ADR-018 cache, and that can disagree with what the
 * screen derives; a column that sometimes contradicts the screen is worse than no column. When it is
 * wanted, the composition root can hand it in the way it hands in the manager's excluded units.
 *
 * NO EXPORT-ONLY COLUMNS AT ALL, for the same reason: everything a Unit knows about itself in core
 * is something a sheet may set. So the export and the template are the same columns, which makes the
 * round trip exact.
 */
export const UNIT_SHEET: SheetDeclaration = {
  key: "units",
  title: "Units",
  area: "core",
  module: null,
  matchKey: "a unit number that building already has",
  columns: [
    {
      header: "Building",
      field: "building",
      kind: "reference",
      required: true,
      aliases: ["building name", "block", "property"],
      help: "The name of the building, exactly as you have it in the system. Download the buildings sheet if you are not sure.",
      example: "Baraka Apartments",
    },
    {
      header: "Unit number",
      field: "unitNumber",
      kind: "text",
      required: true,
      aliases: ["unit", "number", "unit no", "flat", "flat number", "apartment", "apartment number", "door"],
      help: "What is on the door. Two units in one building cannot share it.",
      example: "A-101",
    },
    {
      header: "Floor",
      field: "floorNumber",
      kind: "integer",
      required: true,
      aliases: ["floor number", "storey", "story", "level"],
      help: "A whole number from 1 up. It cannot be higher than the number of floors the building has.",
      example: 1,
    },
    {
      header: "Unit type",
      field: "unitType",
      kind: "reference",
      aliases: ["type", "unit type name", "category"],
      help: "One of your unit types, by name. Leave it blank if you do not use them.",
      example: "2 Bed Deluxe",
    },
    {
      header: "Size (sq ft)",
      field: "sizeSqft",
      kind: "decimal",
      aliases: ["size sqft", "sqft", "square feet", "area sqft"],
      help: "Square feet. Fill in this one OR the square metres, and the other is worked out.",
      example: 850,
    },
    {
      header: "Size (sq m)",
      field: "sizeSqm",
      kind: "decimal",
      aliases: ["size sqm", "sqm", "square metres", "square meters", "area sqm"],
      help: "Square metres. If you fill in both, the square feet is what is kept and this is derived from it.",
    },
    {
      header: "Rooms",
      field: "rooms",
      kind: "integer",
      aliases: ["bedrooms", "no of rooms", "number of rooms"],
      help: "A whole number, or blank.",
      example: 2,
    },
    {
      header: "Bathrooms",
      field: "bathrooms",
      kind: "integer",
      aliases: ["baths", "no of bathrooms", "toilets"],
      help: "A whole number, or blank.",
      example: 1,
    },
    {
      header: "Kitchens",
      field: "kitchens",
      kind: "integer",
      aliases: ["no of kitchens"],
      help: "A whole number, or blank.",
    },
    {
      header: "Laundry rooms",
      field: "laundryRooms",
      kind: "integer",
      aliases: ["laundry", "no of laundry rooms"],
      help: "A whole number, or blank.",
    },
    {
      header: "Used for",
      field: "usagePurpose",
      kind: "text",
      aliases: ["usage", "usage purpose", "purpose", "use"],
      help: "What the unit is used for, if it is worth saying: a shop, an office, a flat.",
      example: "Residential",
    },
    {
      header: "Electricity meter",
      field: "electricityMeterSerial",
      kind: "text",
      aliases: ["electricity meter serial", "power meter", "electric meter", "meter number electricity"],
      help: "The serial number on the meter, as text. Readings are not imported here.",
    },
    {
      header: "Water meter",
      field: "waterMeterSerial",
      kind: "text",
      aliases: ["water meter serial", "meter number water"],
      help: "The serial number on the meter, as text. Readings are not imported here.",
    },
  ],
  excluded: [
    {
      field: "monthlyRent, dailyRent, weeklyRent, biAnnualRent, annualRent",
      because:
        "Every one of them is money, and no money comes in through Excel in v1. They are also not " +
        "stored on the Unit any more: the rents live on pm's RentalProfile (ADR-005), and the Unit " +
        "columns are a mirror. A rent typed into a spreadsheet is a rent nobody agreed to.",
    },
    {
      field: "serviceChargeOverride",
      because:
        "A per-unit override of the owner's service charge rate. It is one step from money - every " +
        "share billed is computed from it - and it belongs on the unit's own screen where the person " +
        "setting it can see what it overrides.",
    },
    {
      field: "facilityId",
      because:
        "A link to a shared facility, which would need a third reference resolver and is not what a " +
        "migration sheet carries. The unit screen has the picker.",
    },
    {
      field: "unitType (as free text)",
      because:
        "The form accepts a typed type name as well as a catalogue id. Accepting both here would let " +
        "a sheet invent a type that is not in the catalogue, and then the catalogue means nothing. " +
        "The Unit type column above resolves against the catalogue or the row is rejected - stricter " +
        "than the form, which is the safe direction.",
    },
    {
      field: "status",
      because:
        "A Unit's occupancy is derived from its leases, never typed. The column that holds it is an " +
        "ADR-018 cache written only by syncUnitOccupancy.",
    },
  ],
};
