/*
 * Data import, step 3: the fingerprint of a table, worked out by PostgreSQL itself over what it holds.
 *
 * Plain SQL, so that psql can run the same text: the proof does not depend on the program that wrote
 * the rows. Equal fingerprints mean equal rows in every column.
 */
export interface Fingerprint {
  rows: number;
  checksum: string;
}

/** Answers one row: `rows`, `checksum`. Rows are hashed in groups, so no text grows with the table. */
export function fingerprintSql(table: string): string {
  if (!/^\w+$/.test(table)) throw new Error("not a table name");
  return `
    SELECT COALESCE(sum(n), 0)::int AS rows,
           encode(sha256(convert_to(COALESCE(string_agg(h, '' ORDER BY part), ''), 'UTF8')), 'hex') AS checksum
      FROM (SELECT left(h, 2) AS part, count(*) AS n, md5(string_agg(h, '' ORDER BY h COLLATE "C")) AS h
              FROM (SELECT md5(to_jsonb(t)::text) AS h FROM "${table}" AS t) AS hashed
             GROUP BY left(h, 2)) AS parts`;
}
