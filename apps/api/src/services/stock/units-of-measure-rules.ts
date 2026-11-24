/**
 * Pure Unit of Measure rules (no Prisma). A Company's Units of Measure are a
 * list it can add to and deactivate from; every Supply and Shop Product counts
 * its stock in one of them (its base unit). Names compare case-insensitively.
 */
import { StockRuleError } from "./stock-rules";

/** Every Company starts with these. */
export const DEFAULT_UNITS_OF_MEASURE = [
  "piece",
  "box",
  "pack",
  "kg",
  "gram",
  "litre",
  "metre",
  "bag",
  "roll",
  "set",
] as const;

const MAX_NAME_LENGTH = 40;

export function normalizeUnitName(name: unknown): string {
  const value = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
  if (!value) throw new StockRuleError("Unit of Measure name is required");
  if (value.length > MAX_NAME_LENGTH) {
    throw new StockRuleError(`Unit of Measure name must be at most ${MAX_NAME_LENGTH} characters`);
  }
  return value;
}

/** The key two names are compared by ("Box" and "box" are the same unit). */
export function unitNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Seeded names a Company does not have yet. */
export function missingDefaultUnits(existing: { name: string }[]): string[] {
  const have = new Set(existing.map((u) => unitNameKey(u.name)));
  return DEFAULT_UNITS_OF_MEASURE.filter((name) => !have.has(name));
}

/** Common free-text spellings of the seeded units (old Shop Product units). */
const ALIASES: Record<string, string> = {
  pc: "piece",
  pcs: "piece",
  pce: "piece",
  piece: "piece",
  pieces: "piece",
  each: "piece",
  ea: "piece",
  unit: "piece",
  units: "piece",
  item: "piece",
  items: "piece",
  bx: "box",
  box: "box",
  boxes: "box",
  pk: "pack",
  pkt: "pack",
  pkts: "pack",
  pack: "pack",
  packs: "pack",
  packet: "pack",
  packets: "pack",
  kg: "kg",
  kgs: "kg",
  kilo: "kg",
  kilos: "kg",
  kilogram: "kg",
  kilograms: "kg",
  g: "gram",
  gm: "gram",
  gms: "gram",
  gr: "gram",
  gram: "gram",
  grams: "gram",
  gramme: "gram",
  grammes: "gram",
  l: "litre",
  lt: "litre",
  ltr: "litre",
  ltrs: "litre",
  liter: "litre",
  liters: "litre",
  litre: "litre",
  litres: "litre",
  m: "metre",
  mtr: "metre",
  mtrs: "metre",
  meter: "metre",
  meters: "metre",
  metre: "metre",
  metres: "metre",
  bag: "bag",
  bags: "bag",
  roll: "roll",
  rolls: "roll",
  set: "set",
  sets: "set",
};

/**
 * Map an old free-text unit (Shop Products had one) onto the Company's list:
 * an existing unit, or the name of one to create. Empty text means "piece".
 */
export function mapFreeTextUnit(
  text: string | null | undefined,
  units: { id: string; name: string }[],
): { unitId: string } | { createName: string } {
  const key = unitNameKey(text ?? "").replace(/\.$/, "");
  const wanted = key ? (ALIASES[key] ?? key) : "piece";
  const match = units.find((u) => unitNameKey(u.name) === wanted);
  if (match) return { unitId: match.id };
  return { createName: wanted.slice(0, MAX_NAME_LENGTH) };
}
