#!/usr/bin/env node
// M1b - the data migration for one aggregate: Company -> Building -> Unit.
//
// Reads MongoDB, emits ONE idempotent SQL file to stdout. It writes nothing itself;
// the caller applies the SQL with `psql -v ON_ERROR_STOP=1` and keeps the exit code.
// Splitting "read + render" from "apply" is what lets the verdict be an exit code
// rather than a sentence the script writes about itself.
//
// Idempotency: every row is an INSERT ... ON CONFLICT (legacy_id) DO UPDATE, and the
// surrogate `id` is DERIVED from the legacy ObjectId (sha256 -> base36), so a second run
// against the same source produces byte-identical SQL and converges to the same rows.
// `created_at` / `updated_at` are carried from the source, never now(): a clock in the
// migration would move the checksum on every run and the idempotency claim would be
// untestable.
//
// MONEY (docs/plans/MONEY-VERDICTS.md): the eight ruled Float fields on Unit are carried
// UNSCALED into the same Float columns. See MONEY_VERDICTS below for the per-field
// verdict and the reason no scaling happens here.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

// Resolved from apps/api, not from this file's own folder, so that a FAULT-PLANTED copy of
// this script can be placed anywhere and still run through the same gate. M1B_API_DIR
// overrides it.
const apiDir = process.env.M1B_API_DIR || new URL('../../', import.meta.url).pathname;
const { MongoClient, ObjectId } = createRequire(
  new URL('package.json', 'file://' + apiDir.replace(/^\/([A-Za-z]:)/, '$1') + '/'),
)('mongodb');

const MONGO_URI = process.env.M1B_MONGO_URI || 'mongodb://127.0.0.1:27017';
const MONGO_DB = process.env.M1B_MONGO_DB || 'sukaan_b23_test';

// Every Float field this migration carries, with its MONEY-VERDICTS.md verdict.
// `scale: 1` is the whole point: ticket 34 ("Expand: minor-unit columns beside the
// floats") has not run, so schema.postgres.prisma still types these as Float and the
// integer minor-unit columns the verdicts convert INTO do not exist yet. Scaling by 100
// into a column still declared Float would be an undeclared scale change, and would
// redden every money comparison in M1c by construction.
const MONEY_VERDICTS = {
  'Unit.sizeSqm': { verdict: 'QUANTITY', scale: 1 },
  'Unit.sizeSqft': { verdict: 'QUANTITY', scale: 1 },
  'Unit.monthlyRent': { verdict: 'MONEY', scale: 1 },
  'Unit.dailyRent': { verdict: 'MONEY', scale: 1 },
  'Unit.weeklyRent': { verdict: 'MONEY', scale: 1 },
  'Unit.biAnnualRent': { verdict: 'MONEY', scale: 1 },
  'Unit.annualRent': { verdict: 'MONEY', scale: 1 },
  'Unit.serviceChargeOverride': { verdict: 'MONEY', scale: 1 },
};

// A numeric field reaching this function without a verdict is a STOP, not a guess.
function money(model, field, value) {
  const key = model + '.' + field;
  const v = MONEY_VERDICTS[key];
  if (!v) {
    throw new Error('STOP: ' + key + ' holds a number and has no MONEY-VERDICTS.md verdict. Not transformed, not guessed.');
  }
  if (value === undefined || value === null) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error('STOP: ' + key + ' is not a finite number: ' + value);
  return n * v.scale;
}

// Deterministic surrogate id, so a re-run renders the same bytes.
const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
function derivedId(model, legacyHex) {
  let n = BigInt('0x' + createHash('sha256').update('m1b|' + model + '|' + legacyHex).digest('hex'));
  let out = '';
  while (out.length < 24) {
    out = B36[Number(n % 36n)] + out;
    n /= 36n;
  }
  return 'c' + out.slice(-24);
}

const hex = (v) => (v == null ? null : (v instanceof ObjectId ? v.toHexString() : String(v)));
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";

function lit(v) {
  if (v === undefined || v === null) return 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (v instanceof Date) return q(v.toISOString()) + '::timestamptz';
  return q(v);
}

const int = (v) => (v == null ? null : Number(v));
const arr = (a) => (a == null ? 'NULL' : 'ARRAY[' + a.map((x) => q(String(x))).join(',') + ']::text[]');
const enumLit = (v, type, dflt) => q(v == null ? dflt : String(v)) + '::"' + type + '"';

function upsert(table, cols, rows) {
  if (rows.length === 0) return '-- ' + table + ': 0 source documents, nothing to upsert';
  const names = cols.map((c) => '"' + c + '"').join(', ');
  const setList = cols
    .filter((c) => c !== 'legacy_id' && c !== 'id')
    .map((c) => '"' + c + '" = EXCLUDED."' + c + '"')
    .join(',\n    ');
  const values = rows.map((r) => '  (' + cols.map((c) => r[c]).join(', ') + ')').join(',\n');
  return 'INSERT INTO "' + table + '" (' + names + ') VALUES\n' + values +
    '\nON CONFLICT ("legacy_id") DO UPDATE SET\n    ' + setList + ';';
}

// `--source-counts` prints `<table>|<document count>` for the three source collections and
// exits. It is the artifact the legacy_id-coverage check is compared against, taken from the
// same database and the same driver as the migration itself.
const sourceCounts = async () => {
  const client = new MongoClient(MONGO_URI);
  await client.connect();
  const db = client.db(MONGO_DB);
  const lines = [];
  for (const [table, coll] of [['company', 'Company'], ['building', 'Building'], ['unit', 'Unit']]) {
    lines.push(table + '|' + (await db.collection(coll).countDocuments()));
  }
  await client.close();
  process.stdout.write(lines.join('\n') + '\n');
};

const main = async () => {
  if (process.argv.includes('--source-counts')) return sourceCounts();

  const client = new MongoClient(MONGO_URI);
  await client.connect();
  const db = client.db(MONGO_DB);

  const companies = await db.collection('Company').find({}).sort({ _id: 1 }).toArray();
  const buildings = await db.collection('Building').find({}).sort({ _id: 1 }).toArray();
  const units = await db.collection('Unit').find({}).sort({ _id: 1 }).toArray();

  const companyPk = new Map(companies.map((c) => [hex(c._id), derivedId('Company', hex(c._id))]));
  const buildingPk = new Map(buildings.map((b) => [hex(b._id), derivedId('Building', hex(b._id))]));

  const out = [];
  out.push('-- GENERATED by apps/api/scripts/m1b/migrate-company-building-unit.mjs');
  out.push('-- source: mongodb ' + MONGO_DB + ' | Company=' + companies.length +
    ' Building=' + buildings.length + ' Unit=' + units.length);
  out.push('-- Out-of-aggregate foreign keys are deliberately NULL; M1b is one aggregate (three tables).');
  out.push('BEGIN;');

  // ---- 1. Company -----------------------------------------------------------
  const companyCols = ['id', 'legacy_id', 'name', 'code', 'phone', 'email', 'country', 'city',
    'address', 'tax_number', 'registration_number', 'domain', 'currency', 'timezone', 'is_active',
    'is_deleted', 'created_at', 'updated_at', 'max_buildings', 'current_plan_id',
    'current_membership_id', 'primary_color', 'secondary_color', 'logo'];
  out.push(upsert('company', companyCols, companies.map((c) => {
    const lg = hex(c._id);
    return {
      id: lit(companyPk.get(lg)),
      legacy_id: lit(lg),
      name: lit(c.name),
      code: lit(c.code ?? null),
      phone: lit(c.phone),
      email: lit(c.email),
      country: lit(c.country),
      city: lit(c.city),
      address: lit(c.address ?? null),
      tax_number: lit(c.taxNumber ?? null),
      registration_number: lit(c.registrationNumber ?? null),
      domain: lit(c.domain ?? null),
      currency: lit(c.currency),
      timezone: lit(c.timezone),
      is_active: lit(c.isActive ?? true),
      is_deleted: lit(c.isDeleted ?? false),
      created_at: lit(c.createdAt),
      updated_at: lit(c.updatedAt),
      max_buildings: lit(int(c.maxBuildings ?? 5)),
      // OUT OF AGGREGATE: subscription_plan / company_membership are not among the three tables.
      current_plan_id: 'NULL',
      current_membership_id: 'NULL',
      primary_color: lit(c.primaryColor ?? null),
      secondary_color: lit(c.secondaryColor ?? null),
      logo: lit(c.logo ?? null),
    };
  })));

  // ---- 2. Building ----------------------------------------------------------
  const buildingCols = ['id', 'legacy_id', 'name', 'code', 'description', 'building_kind',
    'location', 'address', 'street_address', 'city', 'state', 'postal_code', 'country', 'phone',
    'email', 'image_url', 'floors', 'total_units', 'year_built', 'year_renovated', 'parking_spaces',
    'property_manager', 'manager_phone', 'manager_email', 'notes', 'amenities', 'is_head_office',
    'is_active', 'is_deleted', 'created_at', 'updated_at', 'company_id', 'property_id', 'address_id'];
  out.push(upsert('building', buildingCols, buildings.map((b) => {
    const lg = hex(b._id);
    const companyLegacy = hex(b.companyId);
    const companyNew = companyPk.get(companyLegacy);
    if (!companyNew) {
      throw new Error('STOP: Building ' + lg + ' points at Company ' + companyLegacy + ', which is not in the source');
    }
    return {
      id: lit(buildingPk.get(lg)),
      legacy_id: lit(lg),
      name: lit(b.name),
      code: lit(b.code ?? null),
      description: lit(b.description ?? null),
      building_kind: enumLit(b.buildingKind, 'BuildingKind', 'MIXED_USE'),
      location: lit(b.location ?? null),
      address: lit(b.address ?? null),
      street_address: lit(b.streetAddress ?? null),
      city: lit(b.city ?? null),
      state: lit(b.state ?? null),
      postal_code: lit(b.postalCode ?? null),
      country: lit(b.country ?? null),
      phone: lit(b.phone ?? null),
      email: lit(b.email ?? null),
      image_url: lit(b.imageUrl ?? null),
      floors: lit(int(b.floors ?? null)),
      total_units: lit(int(b.totalUnits ?? null)),
      year_built: lit(int(b.yearBuilt ?? null)),
      year_renovated: lit(int(b.yearRenovated ?? null)),
      parking_spaces: lit(int(b.parkingSpaces ?? null)),
      property_manager: lit(b.propertyManager ?? null),
      manager_phone: lit(b.managerPhone ?? null),
      manager_email: lit(b.managerEmail ?? null),
      notes: lit(b.notes ?? null),
      amenities: arr(b.amenities ?? []),
      is_head_office: lit(b.isHeadOffice ?? false),
      is_active: lit(b.isActive ?? true),
      is_deleted: lit(b.isDeleted ?? false),
      created_at: lit(b.createdAt),
      updated_at: lit(b.updatedAt),
      company_id: lit(companyNew),
      // OUT OF AGGREGATE: `property` and `address` are not among the three tables.
      property_id: 'NULL',
      address_id: 'NULL',
    };
  })));

  // ---- 3. Unit --------------------------------------------------------------
  const unitCols = ['id', 'legacy_id', 'unit_number', 'floor_number', 'unit_type', 'size_sqm',
    'size_sqft', 'rooms', 'bathrooms', 'laundry_rooms', 'kitchens', 'image_url', 'monthly_rent',
    'daily_rent', 'weekly_rent', 'bi_annual_rent', 'annual_rent', 'status', 'usage_purpose',
    'electricity_meter_serial', 'water_meter_serial', 'service_charge_override', 'is_deleted',
    'created_at', 'updated_at', 'company_id', 'building_id', 'property_id', 'facility_id',
    'unit_type_id'];
  out.push(upsert('unit', unitCols, units.map((u) => {
    const lg = hex(u._id);
    const companyNew = companyPk.get(hex(u.companyId));
    if (!companyNew) {
      throw new Error('STOP: Unit ' + lg + ' points at Company ' + hex(u.companyId) + ', which is not in the source');
    }
    const buildingNew = u.buildingId == null ? null : buildingPk.get(hex(u.buildingId));
    if (u.buildingId != null && !buildingNew) {
      throw new Error('STOP: Unit ' + lg + ' points at Building ' + hex(u.buildingId) + ', which is not in the source');
    }
    return {
      id: lit(derivedId('Unit', lg)),
      legacy_id: lit(lg),
      unit_number: lit(u.unitNumber),
      floor_number: lit(int(u.floorNumber)),
      unit_type: lit(u.unitType ?? '2+1'),
      size_sqm: lit(money('Unit', 'sizeSqm', u.sizeSqm)),
      size_sqft: lit(money('Unit', 'sizeSqft', u.sizeSqft)),
      rooms: lit(int(u.rooms ?? null)),
      bathrooms: lit(int(u.bathrooms ?? null)),
      laundry_rooms: lit(int(u.laundryRooms ?? null)),
      kitchens: lit(int(u.kitchens ?? null)),
      image_url: lit(u.imageUrl ?? null),
      monthly_rent: lit(money('Unit', 'monthlyRent', u.monthlyRent)),
      daily_rent: lit(money('Unit', 'dailyRent', u.dailyRent)),
      weekly_rent: lit(money('Unit', 'weeklyRent', u.weeklyRent)),
      bi_annual_rent: lit(money('Unit', 'biAnnualRent', u.biAnnualRent)),
      annual_rent: lit(money('Unit', 'annualRent', u.annualRent)),
      status: enumLit(u.status, 'UnitStatus', 'AVAILABLE'),
      usage_purpose: lit(u.usagePurpose ?? null),
      electricity_meter_serial: lit(u.electricityMeterSerial ?? null),
      water_meter_serial: lit(u.waterMeterSerial ?? null),
      service_charge_override: lit(money('Unit', 'serviceChargeOverride', u.serviceChargeOverride)),
      is_deleted: lit(u.isDeleted ?? false),
      created_at: lit(u.createdAt),
      updated_at: lit(u.updatedAt),
      company_id: lit(companyNew),
      building_id: lit(buildingNew),
      // OUT OF AGGREGATE: `property`, `facility` and `unit_type` are not among the three tables.
      property_id: 'NULL',
      facility_id: 'NULL',
      unit_type_id: 'NULL',
    };
  })));

  out.push('COMMIT;');
  process.stdout.write(out.join('\n') + '\n');
  await client.close();
};

main().catch((e) => {
  process.stderr.write(String(e.stack || e) + '\n');
  process.exit(1);
});
