/*
 * Data import, step 5: is the number PostgreSQL holds the number the source holds? Read here from the
 * raw stored types, and never rounded. The load reads numbers with code of its own.
 *
 *   source                              PostgreSQL must hold
 *   a double, whole number or long      exactly that number; 0 and -0 differ in a double column
 *   nothing, or null                    nothing. 0 is not nothing. Where the import is known to fill in
 *                                       the column's standard value, exactly that value
 *   NaN, an infinity, text, a decimal   never loaded: a row that holds one belongs in the refused list
 */
import type { NumberColumn } from "./models";

type Raw = { _bsontype?: string; value?: unknown; toBigInt?: () => bigint };
export type Read = { number: number | bigint } | { nothing: true } | { not: string };

export function readSource(value: unknown): Read {
  if (value === undefined || value === null) return { nothing: true };
  const raw = value as Raw;
  if (raw._bsontype === "Long") return { number: raw.toBigInt!() };
  const number = ["Double", "Int32"].includes(raw._bsontype ?? "") ? raw.value : value;
  if (typeof number === "number")
    return Number.isFinite(number) ? { number } : { not: "a number that is not finite" };
  return { not: raw._bsontype === "Decimal128" ? "a decimal" : "not a number" };
}

/** Why they are not the same, or undefined when they are. `target` is PostgreSQL's own text. */
export function differs(
  kind: "float" | "whole",
  source: unknown,
  target: string | null,
  standard?: string | null,
): string | undefined {
  const read = readSource(source);
  if ("not" in read) return `the source holds ${read.not}`;
  if ("nothing" in read) {
    const wanted = standard ?? null;
    if (wanted === null || target === null)
      return wanted === target ? undefined : wanted === null ? "empty in the source" : "empty";
    return Object.is(Number(wanted), Number(target)) ? undefined : "not the standard value";
  }
  if (target === null) return "empty in PostgreSQL";
  const same =
    typeof read.number === "bigint"
      ? Number.isInteger(Number(target)) &&
        read.number === (kind === "whole" ? BigInt(target) : BigInt(Number(target)))
      : kind === "float"
        ? Object.is(read.number, Number(target))
        : read.number === Number(target);
  return same ? undefined : "another number";
}

/** Every number inside a JSON value or a list, with its place. PostgreSQL's JSON has no -0. */
export function numbersInside(value: unknown): string {
  const found: string[] = [];
  const walk = (at: unknown, place: string): void => {
    const read = readSource(at);
    if ("number" in read) found.push(`${place} ${Number(read.number) + 0}`);
    else if (Array.isArray(at)) at.forEach((item, i) => walk(item, `${place}/${i}`));
    else if ("not" in read && read.not !== "not a number") found.push(`${place} ${read.not}`);
    else if (at && Object.getPrototypeOf(at) === Object.prototype)
      for (const [key, item] of Object.entries(at))
        // A key can be an id, which the import replaces.
        walk(item, `${place}/${/^[0-9a-z]{24,}$/.test(key) ? "*" : key}`);
  };
  walk(value, "");
  return found.sort().join("\n");
}

export function cellDiffers(
  { kind }: NumberColumn,
  source: unknown,
  target: unknown,
  standard?: string | null,
): string | undefined {
  if (kind !== "inside") return differs(kind, source, target as string | null, standard);
  return numbersInside(source) === numbersInside(target) ? undefined : "other numbers inside";
}
