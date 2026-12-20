/*
 * Data import, step 3: the new id of a row, and old ids held inside text, JSON and lists.
 *
 * Pure, and the only place an id is translated. The new id is worked out from the model and the old id
 * alone, so every run gives the same one and a link can be written before the row it names.
 */
import { createHash } from "crypto";

/** One prefix for every run. Changing it changes every id, so reports could no longer be compared. */
const PREFIX = "darify-import";
const BASE36 = "0123456789abcdefghijklmnopqrstuvwxyz";

export function newId(model: string, oldId: string): string {
  if (!isOldId(oldId)) throw new Error(`not the id of a ${model} row`);
  let n = BigInt(
    `0x${createHash("sha256").update(`${PREFIX}|${model}|${oldId.toLowerCase()}`).digest("hex")}`,
  );
  let out = "";
  for (let i = 0; i < 24; i += 1) {
    out = BASE36[Number(n % 36n)] + out;
    n /= 36n;
  }
  return `c${out}`;
}

export const isOldId = (text: string): boolean => /^[0-9a-f]{24}$/i.test(text);

/** 24 hex digits that are not part of a longer run of them, such as a fingerprint. */
const TOKEN = /(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])/gi;

/** Every text inside a value, object keys included. */
function* textsIn(value: unknown): Generator<string> {
  if (typeof value === "string") yield value;
  else if (Array.isArray(value)) for (const item of value) yield* textsIn(item);
  else if (value && typeof value === "object")
    for (const [key, item] of Object.entries(value)) {
      yield key;
      yield* textsIn(item);
    }
}

/** The old ids that may be inside a value, in lower case. */
export function oldIdsIn(value: unknown): string[] {
  return [...textsIn(value)].flatMap((text) =>
    (text.match(TOKEN) ?? []).map((id) => id.toLowerCase()),
  );
}

/** The value with each old id replaced where `translate` knows it; anything else stays as it is. */
export function translateInside(
  value: unknown,
  translate: (oldId: string) => string | undefined,
): unknown {
  const swap = (text: string) => text.replace(TOKEN, (id) => translate(id.toLowerCase()) ?? id);
  if (typeof value === "string") return swap(value);
  if (Array.isArray(value)) return value.map((item) => translateInside(item, translate));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [swap(key), translateInside(item, translate)]),
    );
  return value;
}
