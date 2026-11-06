/**
 * Address, the core record (ADR-029, CONTEXT.md "Address"): a postal or physical location recorded
 * once. Phase 0 step 4 copies each Building's address fields into one Address and points the
 * Building at it. Pure: no Prisma client here.
 *
 * Building's seven legacy fields and the Address field each is copied to. `location` becomes
 * `locality` because CONTEXT.md reserves "location" (it is ambiguous with a Property).
 */
export const BUILDING_ADDRESS_FIELDS = {
  location: "locality",
  address: "line",
  streetAddress: "street",
  city: "city",
  state: "state",
  postalCode: "postalCode",
  country: "country",
} as const;

export type LegacyBuildingAddressKey = keyof typeof BUILDING_ADDRESS_FIELDS;
export type AddressKey = (typeof BUILDING_ADDRESS_FIELDS)[LegacyBuildingAddressKey];
export type AddressValues = Record<AddressKey, string | null>;
export type LegacyBuildingAddress = Record<LegacyBuildingAddressKey, string | null>;

export const LEGACY_BUILDING_ADDRESS_KEYS = Object.keys(BUILDING_ADDRESS_FIELDS) as LegacyBuildingAddressKey[];

/** `select` for a Building's legacy address fields. */
export const LEGACY_BUILDING_ADDRESS_SELECT = Object.fromEntries(LEGACY_BUILDING_ADDRESS_KEYS.map((k) => [k, true])) as Record<
  LegacyBuildingAddressKey,
  true
>;

/** `select` for an Address's values. */
export const ADDRESS_VALUES_SELECT = Object.fromEntries(Object.values(BUILDING_ADDRESS_FIELDS).map((k) => [k, true])) as Record<AddressKey, true>;

/** The Address values for a Building's legacy fields. A missing field is copied as null. */
export function addressValuesFromBuilding(b: Partial<Record<LegacyBuildingAddressKey, string | null | undefined>>): AddressValues {
  const out = {} as AddressValues;
  for (const k of LEGACY_BUILDING_ADDRESS_KEYS) out[BUILDING_ADDRESS_FIELDS[k]] = b[k] ?? null;
  return out;
}

/** The legacy Building fields rebuilt from an Address. */
export function legacyBuildingAddressFrom(a: Partial<Record<AddressKey, string | null | undefined>>): LegacyBuildingAddress {
  const out = {} as LegacyBuildingAddress;
  for (const k of LEGACY_BUILDING_ADDRESS_KEYS) out[k] = a[BUILDING_ADDRESS_FIELDS[k]] ?? null;
  return out;
}

/** The legacy fields whose value differs from the Address (null and missing are the same). */
export function buildingAddressMismatches(
  b: Partial<Record<LegacyBuildingAddressKey, string | null | undefined>>,
  a: Partial<Record<AddressKey, string | null | undefined>>,
): LegacyBuildingAddressKey[] {
  return LEGACY_BUILDING_ADDRESS_KEYS.filter((k) => (b[k] ?? null) !== (a[BUILDING_ADDRESS_FIELDS[k]] ?? null));
}
