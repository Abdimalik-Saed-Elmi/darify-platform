import type { SheetDeclaration } from "@/kernel/excel/sheet-declaration";

/**
 * THE UNIT TYPES COLUMN DECLARATION (item Z, ticket 07).
 *
 * The catalogue the units sheet resolves against. It is declared AFTER units in the registry but it
 * is the one a company fills in FIRST: a units file naming "2 Bed Deluxe" is rejected until that
 * type exists, and ticket 04 made that strictness deliberate - if a sheet can invent a type, the
 * catalogue stops meaning anything.
 *
 * THE SERVICE CHARGE RATE IS NOT HERE, and it is the whole reason this declaration needed thinking
 * about rather than typing out. `UnitType.serviceChargeRate` is the monthly Owner Service Charge for
 * every unit of the type: one cell in one row, multiplied by every unit that points at it, every
 * month. That is money arriving by spreadsheet with leverage, and v1 lets none in.
 *
 * Only ticket 07's unit-types half is built. There is no Plot model in this schema at all, so the
 * plots half has nothing to import into - recorded rather than quietly dropped.
 */
export const UNIT_TYPE_SHEET: SheetDeclaration = {
  key: "unit-types",
  title: "Unit types",
  area: "core",
  module: null,
  matchKey: "a unit type name you already have",
  columns: [
    {
      header: "Name",
      field: "name",
      kind: "text",
      required: true,
      aliases: ["unit type", "type", "type name", "unit type name", "category"],
      help: "What you call this kind of unit. This is what the units sheet matches against, so spell it the way you will spell it there.",
      example: "2 Bed Deluxe",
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
      example: 1,
    },
    {
      header: "Laundry rooms",
      field: "laundryRooms",
      kind: "integer",
      aliases: ["laundry", "no of laundry rooms"],
      help: "A whole number, or blank.",
    },
    {
      header: "Size (sq m)",
      field: "unitSizeSm",
      kind: "decimal",
      aliases: ["size sqm", "sqm", "square metres", "square meters", "size"],
      help: "The typical size of a unit of this kind, in square metres.",
      example: 78,
    },
    // ----- export only -----
    {
      header: "Status",
      field: "isActive",
      kind: "text",
      exportOnly: true,
      help: "Active or Inactive, as the unit types screen shows it. An import always creates an active type.",
    },
  ],
  excluded: [
    {
      field: "serviceChargeRate",
      because:
        "The monthly Owner Service Charge for every unit of this type: one cell, multiplied by every " +
        "unit that points at it, every month. It is money with leverage, and no money comes in " +
        "through Excel in v1. It is set on the unit type's own screen, where the person setting it " +
        "can see what it applies to.",
    },
    {
      field: "isActive",
      because:
        "An import creates new types, and a new type is active - there is no sense in creating one " +
        "switched off. It is shown on the way out so a round trip tells you which of yours are " +
        "retired, and set on the screen.",
    },
  ],
};
