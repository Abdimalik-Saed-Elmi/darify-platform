/*
 * Issue #134 - A SCENARIO PATH'S `:param` SEGMENTS, RESOLVED PER ARM BY NATURAL KEY. PURE: no database.
 *
 * MongoDB and PostgreSQL give the same row different ids, so a scenario can never write an id into a
 * path. It writes the route's own template and says, per segment, WHICH ROW it means:
 *
 *   "path": "/api/v1/admin/facilities/:facilityId",
 *   "params": { "facilityId": { "model": "Facility",
 *                               "where": { "companyId": { "model": "Company", "where": { "name": "Hamar Homes" } },
 *                                          "name": "P2 Sauna" } } }
 *
 * A `where` is the setup edits' shape (Prisma model and field names, literal values) with one addition: a
 * value that is itself `{ model, where }` is another row, resolved on the same arm first - so a foreign key
 * in a natural key is written as the row it points at, never as an id. run.ts looks each reference up on
 * each arm, immediately before that arm's request (a row an earlier request created is found), and
 * refuses unless it matches exactly one row there. The report keeps the template, never an arm's id.
 */

export type RowRef = { model: string; where: Record<string, unknown> };
export type PathParams = Record<string, RowRef>;

export function isRowRef(v: unknown): v is RowRef {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v) && typeof (v as RowRef).model === "string" &&
    Boolean((v as RowRef).where) && typeof (v as RowRef).where === "object" && !Array.isArray((v as RowRef).where);
}

/** The `:name` segments of a route template, in order. A segment that is only partly a parameter is refused. */
export function pathParamNames(template: string): string[] {
  const names: string[] = [];
  for (const seg of template.split("/")) {
    if (seg.startsWith(":")) {
      if (!/^:[A-Za-z_][A-Za-z0-9_]*$/.test(seg)) throw new Error(`path segment ${seg} is not a plain :param`);
      names.push(seg.slice(1));
    } else if (seg.includes(":")) {
      throw new Error(`path segment ${seg} is only partly a parameter; write the whole segment as :name`);
    }
  }
  return names;
}

function refProblems(at: string, v: unknown): string[] {
  if (!isRowRef(v)) return [`${at} is not { model, where }`];
  if (!Object.keys(v.where).length) return [`${at} has an empty where: it would match any row`];
  return Object.entries(v.where).flatMap(([k, x]) => (x && typeof x === "object" && "model" in (x as object) ? refProblems(`${at}.where.${k}`, x) : []));
}

/** Everything wrong between a template and its params; empty when every :param is declared and every declaration used. */
export function paramProblems(template: string, params: PathParams | undefined): string[] {
  const names = pathParamNames(template);
  const declared = Object.keys(params ?? {});
  return [
    ...names.filter((n) => !declared.includes(n)).map((n) => `:${n} has no entry in params`),
    ...declared.filter((d) => !names.includes(d)).map((d) => `params.${d} names no :${d} segment of the path`),
    ...declared.filter((d) => names.includes(d)).flatMap((d) => refProblems(`params.${d}`, (params as PathParams)[d])),
  ];
}

/** The template with each :param replaced by that arm's id, encoded so an id can never add a segment. */
export function fillPath(template: string, values: Record<string, string>): string {
  return template
    .split("/")
    .map((seg) => {
      if (!seg.startsWith(":")) return seg;
      const v = values[seg.slice(1)];
      if (typeof v !== "string") throw new Error(`no value for ${seg}; a :param is never sent literally`);
      return encodeURIComponent(v);
    })
    .join("/");
}
