export type UnitNumberingScheme = "sequential" | "floor_based" | "floor_letter";

export interface UnitGenerationConfig {
  numberingScheme: UnitNumberingScheme;
  unitPrefix: string;
  startNumber: number;
  padLength: number;
  unitsPerFloor: number[];
}

export interface GeneratedUnitRow {
  unitNumber: string;
  floorNumber: number;
}

const FLOOR_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export const UNIT_NUMBERING_SCHEMES = [
  "sequential",
  "floor_based",
  "floor_letter",
] as const;

function formatUnitNumber(prefix: string, numPart: string): string {
  const p = prefix.trim();
  if (!p) return numPart;
  return `${p} ${numPart}`.trim();
}

export function generateUnitsFromConfig(
  config: UnitGenerationConfig,
): GeneratedUnitRow[] {
  const { numberingScheme, unitPrefix, startNumber, padLength, unitsPerFloor } =
    config;
  const rows: GeneratedUnitRow[] = [];
  let globalSeq = 0;

  for (let floorIdx = 0; floorIdx < unitsPerFloor.length; floorIdx++) {
    const floor = floorIdx + 1;
    const count = Math.max(0, unitsPerFloor[floorIdx] ?? 0);

    for (let seq = 0; seq < count; seq++) {
      let numPart: string;

      if (numberingScheme === "floor_based") {
        const num = floor * 100 + (seq + 1);
        numPart =
          padLength > 0
            ? String(num).padStart(padLength, "0")
            : String(num);
      } else if (numberingScheme === "floor_letter") {
        const letter = FLOOR_LETTERS[seq];
        if (!letter) break;
        numPart = `${floor}${letter}`;
      } else {
        const num = startNumber + globalSeq;
        globalSeq++;
        numPart =
          padLength > 0
            ? String(num).padStart(padLength, "0")
            : String(num);
      }

      rows.push({
        unitNumber: formatUnitNumber(unitPrefix, numPart),
        floorNumber: floor,
      });
    }
  }

  return rows;
}

export function totalUnitsFromPerFloor(unitsPerFloor: number[]): number {
  return unitsPerFloor.reduce((sum, n) => sum + Math.max(0, n), 0);
}
