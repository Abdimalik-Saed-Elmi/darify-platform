import type { SheetDeclaration } from "@/kernel/excel/sheet-declaration";

/**
 * THE BUILDINGS COLUMN DECLARATION (item Z, tickets 01 to 03).
 *
 * Core owns the Building (src/architecture/area-register.ts), so its declaration lives here. It
 * imports the kernel type and nothing else: a declaration describes columns, it does not read or
 * write anything.
 *
 * The columns are the ones buildingCreateSchema already accepts (src/validation/admin/building/
 * BuildingValidation.ts). That is deliberate - the import must not be able to set a field the form
 * cannot, or the two paths have different rules and the sheet becomes the back door.
 *
 * pm has no Module switch (ADR-027), and a Building is core, so `module` is null and there is no
 * off-means-gone case to assert here. The plots and the quota basis, in tickets 07 and 08, are the
 * ones that sit behind sales and assoc.
 */
export const BUILDING_SHEET: SheetDeclaration = {
  key: "buildings",
  title: "Buildings",
  area: "core",
  module: null,
  matchKey: "a building name you already have",
  columns: [
    {
      header: "Building name",
      field: "name",
      kind: "text",
      required: true,
      /*
       * "property name" was here and is gone. A Property is a site or parcel of land that HOLDS
       * buildings (CONTEXT.md; ADR-006 rejected treating Property as an alias for Building), and an
       * alias table is literally the thing that ADR rejected - in the one place a person reads.
       *
       * "block" stays. CONTEXT.md's avoid list is for MODEL names, and this is not a model name: it
       * is a heading somebody has already typed in a file they are trying to upload. Refusing their
       * file over the word teaches them nothing.
       */
      aliases: ["name", "building", "block"],
      help: "The name you call it on the ground. This is what a duplicate is matched on.",
      example: "Baraka Apartments",
    },
    {
      header: "Code",
      field: "code",
      kind: "text",
      aliases: ["building code", "ref", "reference"],
      help: "Your own short reference, if you use one.",
      example: "BRK",
    },
    {
      header: "Kind",
      field: "buildingKind",
      kind: "enum",
      values: ["RESIDENTIAL", "COMMERCIAL", "MIXED_USE"],
      aliases: ["building kind", "type", "building type", "use"],
      help: "Leave blank if you are not sure; it can be set on the building later.",
      example: "RESIDENTIAL",
    },
    {
      header: "Street address",
      field: "streetAddress",
      kind: "text",
      aliases: ["street", "address line 1", "street name"],
      help: "The street, as you would write it on an envelope.",
      example: "Maka Al Mukarama Road",
    },
    {
      header: "City",
      field: "city",
      kind: "text",
      aliases: ["town", "district"],
      help: "",
      example: "Mogadishu",
    },
    {
      header: "State",
      field: "state",
      kind: "text",
      aliases: ["region", "province"],
      help: "",
      example: "Banadir",
    },
    {
      header: "Postal code",
      field: "postalCode",
      kind: "text",
      aliases: ["post code", "zip", "zip code"],
      help: "",
    },
    {
      header: "Country",
      field: "country",
      kind: "text",
      aliases: ["nation"],
      help: "Leave blank and the company's own country is used.",
      example: "Somalia",
    },
    {
      header: "Area or location",
      field: "location",
      kind: "text",
      aliases: ["location", "area", "neighbourhood", "neighborhood"],
      help: "The part of town, if the street alone would not find it.",
      example: "Hodan",
    },
    {
      header: "Phone",
      field: "phone",
      kind: "text",
      aliases: ["building phone", "telephone", "tel"],
      help: "The building's own number, not the manager's.",
      example: "+252615000000",
    },
    {
      header: "Email",
      field: "email",
      kind: "text",
      aliases: ["building email", "e-mail"],
      help: "Rejected if it is not an email address.",
    },
    {
      header: "Floors",
      field: "floors",
      kind: "integer",
      aliases: ["number of floors", "storeys", "stories"],
      help: "A whole number, at least 1.",
      example: 4,
    },
    {
      header: "Total units",
      field: "totalUnits",
      kind: "integer",
      aliases: ["units", "number of units", "no of units"],
      help: "How many units it has. This does not create the units - they come in their own sheet.",
      example: 16,
    },
    {
      header: "Year built",
      field: "yearBuilt",
      kind: "integer",
      aliases: ["built", "year of construction"],
      help: "A four-digit year between 1800 and 2100.",
      example: 2015,
    },
    {
      header: "Year renovated",
      field: "yearRenovated",
      kind: "integer",
      aliases: ["renovated", "year of renovation"],
      help: "A four-digit year between 1800 and 2100.",
    },
    {
      header: "Parking spaces",
      field: "parkingSpaces",
      kind: "integer",
      aliases: ["parking", "car parks"],
      help: "A whole number, or blank.",
      example: 8,
    },
    {
      header: "Property manager",
      field: "propertyManager",
      kind: "text",
      aliases: ["manager", "manager name", "caretaker"],
      help: "The person's name as text. This does not give anybody a login.",
      example: "Ahmed Yusuf",
    },
    {
      header: "Manager phone",
      field: "managerPhone",
      kind: "text",
      aliases: ["manager telephone", "caretaker phone"],
      help: "",
      example: "+252615000001",
    },
    {
      header: "Manager email",
      field: "managerEmail",
      kind: "text",
      aliases: ["manager e-mail"],
      help: "Rejected if it is not an email address.",
    },
    {
      header: "Description",
      field: "description",
      kind: "text",
      aliases: ["about", "details"],
      help: "",
    },
    {
      header: "Notes",
      field: "notes",
      kind: "text",
      aliases: ["remarks", "comment", "comments"],
      help: "Anything the columns above have no place for.",
    },
    // ----- export only: what the list screen shows, and what a sheet may not set -----
    {
      header: "Status",
      field: "isActive",
      // The FIELD is a boolean; the CELL is the word Active or Inactive. `kind` says how a cell is
      // READ on the way in, and an export-only column is never read on the way in, so "text" here
      // describes what is written rather than a claim that isActive is text.
      kind: "text",
      exportOnly: true,
      help: "Active or Inactive, as the list screen shows it. An import always creates an active building.",
    },
    {
      header: "Units",
      field: "unitCount",
      kind: "integer",
      exportOnly: true,
      help: "How many units the building has now. Counted, which is why Total units above is its own column - that one is what somebody told you, this one is what the system holds.",
    },
  ],
  excluded: [
    {
      field: "autoGenerate",
      because:
        "It carries defaultMonthlyRent, which is money, and no money comes in through Excel in v1. " +
        "It would also silently create units as a side effect of importing a building, which is the " +
        "opposite of a sheet that says what it does.",
    },
    {
      field: "isHeadOffice",
      because:
        "A company has at most one head office and the form enforces it. Fifty rows could each claim " +
        "to be it, and the honest answer to a file like that is a rejection nobody asked for. Set it " +
        "on the one building afterwards.",
    },
    {
      field: "pin",
      because:
        "A map pin is a latitude and longitude pair with its own refusals (brief 17). A spreadsheet " +
        "column of coordinates typed by hand is a wrong pin waiting to happen; the building screen " +
        "has a map.",
    },
    {
      field: "amenities",
      because:
        "A list inside one cell needs a separator convention that every person filling the sheet " +
        "would have to be told. It can come later, once there is a reason to.",
    },
  ],
};
