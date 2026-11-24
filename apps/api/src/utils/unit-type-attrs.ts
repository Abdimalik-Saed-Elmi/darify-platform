/** Convert catalog m² size to sq ft (matches BuildingUnitController sizing). */
export function sqmToSqft(sqm: number): number {
  return Math.round(sqm / 0.092903);
}

/** Attributes copied from a catalog UnitType onto Unit rows */
export function unitAttributesFromType(unitType: {
  name: string;
  rooms: number | null;
  bathrooms: number | null;
  laundryRooms: number | null;
  kitchens: number | null;
  unitSizeSm: number | null;
}) {
  return {
    unitType: unitType.name,
    rooms: unitType.rooms,
    bathrooms: unitType.bathrooms,
    laundryRooms: unitType.laundryRooms,
    kitchens: unitType.kitchens,
    ...(unitType.unitSizeSm != null
      ? {
          sizeSqm: unitType.unitSizeSm,
          sizeSqft: sqmToSqft(unitType.unitSizeSm),
        }
      : {}),
  };
}
