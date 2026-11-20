import type { SheetDeclaration } from "@/kernel/excel/sheet-declaration";

/**
 * THE TENANTS COLUMN DECLARATION (item Z, ticket 05).
 *
 * Tenant is pm's model (src/architecture/area-register.ts), so this is the first declaration outside
 * core - and the reason the registry had to learn to be handed a sheet rather than import every one
 * of them (platform reads kernel and core only; `src/areas/platform/excel/sheet-registry.ts`).
 *
 * THE ALIASES ARE THE OLD DIALOG'S, deliberately and almost exactly. The import this replaces keeps
 * its column aliases in a React component the API has never seen, and people have been uploading
 * files against them. Every one of those headings still works, so a file that imported last month
 * still imports - which is also why `normaliseHeader` folds underscores, dots, slashes and hyphens:
 * that dialog did, and `id_number` must keep matching.
 *
 * ONE PLACE WHERE IT IS NOT THE SAME, and it is written down rather than discovered: the dialog had a
 * single "ID number" field whose aliases included both "national id" and "passport number", so one
 * heading could land in either column depending on what else the row said. Here they are two
 * columns - National ID and Passport number - and each heading goes to exactly one of them. A
 * person's passport number has never belonged in a national ID field.
 *
 * NO EXPORT-ONLY COLUMNS. What the tenants register adds to a tenant - what they owe, whether a
 * lease is running - is money and leases, computed by pm's own services and shown on the screen. A
 * balance in a migration sheet is money arriving by spreadsheet from the other direction: somebody
 * would reconcile against it. So the export is the tenant's own record, and the round trip is exact.
 */
export const TENANT_SHEET: SheetDeclaration = {
  key: "tenants",
  title: "Tenants",
  area: "pm",
  module: null,
  matchKey: "a phone number you already have (or, for a row with no phone, a name with no phone)",
  columns: [
    {
      header: "Full name",
      field: "displayName",
      kind: "text",
      required: true,
      aliases: ["name", "tenant name", "display name", "fullname"],
      help: "The name you call them. A row has to have one, even when nothing else is known.",
      example: "Ahmed Yusuf Hassan",
    },
    {
      header: "Phone",
      field: "contactPhone",
      kind: "text",
      aliases: ["phone number", "mobile", "contact phone", "tel"],
      help: "Their number. This is what a duplicate is matched on, so it is worth filling in.",
      example: "+252615000000",
    },
    {
      header: "Email",
      field: "contactEmail",
      kind: "text",
      aliases: ["contact email", "e-mail"],
      help: "",
    },
    {
      header: "Title",
      field: "title",
      kind: "text",
      aliases: ["salutation"],
      help: "Mr, Mrs, Dr - whatever you use.",
    },
    {
      header: "Gender",
      field: "gender",
      kind: "text",
      aliases: ["sex"],
      help: "",
    },
    {
      header: "ID type",
      field: "idType",
      kind: "text",
      aliases: ["document type", "idtype"],
      help: "What kind of document the number below is from.",
    },
    {
      header: "National ID",
      field: "nationalId",
      kind: "text",
      aliases: ["id number", "id no", "idnumber"],
      help: "Their national identity number, if you have it.",
    },
    {
      header: "Passport number",
      field: "passportNumber",
      kind: "text",
      aliases: ["passport"],
      help: "Kept apart from the national ID, because they are not the same number.",
    },
    {
      header: "Nationality",
      field: "nationality",
      kind: "text",
      aliases: ["country"],
      help: "",
      example: "Somali",
    },
    {
      header: "Date of birth",
      field: "dateOfBirth",
      kind: "date",
      aliases: ["dob", "birth date", "birthdate"],
      help: "Format the cell as a date, or type it as 1990-04-03 (year-month-day).",
    },
    {
      header: "Occupation",
      field: "occupation",
      kind: "text",
      aliases: ["job", "profession"],
      help: "",
    },
    {
      header: "Employer",
      field: "employer",
      kind: "text",
      aliases: ["works at", "company"],
      help: "",
    },
    {
      header: "Reference 1 name",
      field: "emergencyContactName",
      kind: "text",
      aliases: ["ref 1 name", "reference name", "emergency contact name", "ref1 name"],
      help: "Somebody to call about them. The system calls this the emergency contact.",
    },
    {
      header: "Reference 1 phone",
      field: "emergencyContactPhone",
      kind: "text",
      aliases: ["ref 1 phone", "reference phone", "emergency contact phone", "ref1 phone"],
      help: "",
    },
    {
      header: "Reference 2 name",
      field: "reference2Name",
      kind: "text",
      aliases: ["ref 2 name", "ref2 name"],
      help: "",
    },
    {
      header: "Reference 2 phone",
      field: "reference2Phone",
      kind: "text",
      aliases: ["ref 2 phone", "ref2 phone"],
      help: "",
    },
    {
      header: "Notes",
      field: "notes",
      kind: "text",
      aliases: ["details", "remarks"],
      help: "Anything the columns above have no place for.",
    },
  ],
  excluded: [
    {
      field: "userId",
      because:
        "Linking a tenant to a login is addressed by an id, and no sheet carries ids - that is the " +
        "create-only rule. It is also not a migration concern: the logins come later, from the " +
        "tenant's own screen, once the people exist.",
    },
    {
      field: "photoUrl",
      because:
        "A photograph is a file somebody uploads, not a cell. A URL typed into a sheet points at " +
        "something this system does not hold and cannot be sure will still be there.",
    },
    {
      field: "the unit or lease a tenant is in",
      because:
        "A lease is money - a rent, a deposit, a term - and no money comes in through Excel in v1. " +
        "The sheet creates the PEOPLE; who lives where is a lease, made on the lease screen.",
    },
  ],
};
