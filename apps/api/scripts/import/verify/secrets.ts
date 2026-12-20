/*
 * Data import, step 5: every stored credential still opens with the application's key. The steps are
 * those of src/utils/sms-credentials-crypto.ts, written again: loading that file could read another key
 * from a local .env. Nothing of a credential, or of an error about one, leaves this file.
 */
import { createDecipheriv, createHash, timingSafeEqual } from "crypto";
import { CannotStart, type ReadOnlySource } from "../counts/read-only";
import type { Shape } from "./models";
import type { Ask } from "./postgres";
import { aggregate } from "./rows";

function opens(stored: string, key: Buffer): boolean {
  const all = Buffer.from(stored, "base64");
  if (all.length < 33) return false;
  try {
    const open = createDecipheriv("aes-256-gcm", key, all.subarray(0, 16));
    open.setAuthTag(all.subarray(16, 32));
    open.update(all.subarray(32));
    open.final();
    return true;
  } catch {
    return false;
  }
}

/** Columns with a credential in them -> how many, and how many are wrong. */
export async function checkSecrets(
  source: ReadOnlySource,
  ask: Ask,
  shape: Shape,
  secret: string | undefined,
) {
  const columns = await ask<{ table: string; column: string }>(
    `SELECT c.relname::text AS "table", a.attname::text AS "column" FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT a.attisdropped
        AND a.attname LIKE '%\\_encrypted' ORDER BY 1, 2`,
  );
  if (!columns.length)
    throw new CannotStart("the target has no column for an encrypted credential");
  const digest = (text: string) => createHash("sha256").update(text).digest();
  const wrong: string[] = [];
  let stored = 0;
  for (const { table, column } of columns) {
    const m = [...shape.models.values()].find((x) => x.table === table);
    const field = [...(m?.fields ?? [])].find(([, name]) => name === column)?.[0];
    if (!m || !field)
      throw new CannotStart(`${table}.${column} is not a column of an imported model`);
    const here = new Map<string, Buffer>();
    for await (const row of aggregate(source, m.collection, [
      { $match: { [field]: { $nin: [null, ""] } } },
      { $project: { [field]: 1 } },
    ]))
      here.set(String(row._id), digest(String(row[field])));
    const refused = await ask<{ id: string }>(
      `SELECT old_id AS id FROM data_import.refusal WHERE model = '${m.model}'`,
    );
    for (const { id } of refused) here.delete(id);
    const there = await ask<{ id: string | null; value: string }>(
      `SELECT legacy_id AS id, "${column}" AS value FROM "${table}" WHERE "${column}" <> ''`,
    );
    stored += Math.max(there.length, here.size);
    if (!there.length && !here.size) continue;
    const key = secret?.trim();
    if (!key)
      throw new CannotStart("SMS_CREDENTIALS_KEY is not set, so no credential can be tried");
    const shut = there.filter((r) => !opens(r.value, digest(key))).length;
    if (shut) wrong.push(`${table}.${column}: ${shut} of ${there.length} do not decrypt`);
    const same = there.filter((r) => {
      const was = here.get(r.id ?? "");
      return was && timingSafeEqual(was, digest(r.value));
    }).length;
    const other = Math.max(there.length, here.size) - same;
    if (other) wrong.push(`${table}.${column}: ${other} not what the source holds`);
  }
  return { wrong, stored, columns: columns.length };
}
