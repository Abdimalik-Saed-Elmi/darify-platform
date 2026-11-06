/**
 * Golden-master harness: canonical JSON. Every transformation here is a mask-register entry
 * (docs/plans/PHASE-0-mask-register.md); nothing else is changed.
 *
 *   R1  ObjectIds -> stable labels `<Model>#<n>`, numbered by first appearance in the file
 *       (walk order = canonical key order, array order as delivered).
 *   R2  `createdAt` / `updatedAt` values -> `t#<rank>`: the rank of the stamp among all audit
 *       stamps in the file. Order and equality survive; the absolute value (a synthetic audit
 *       clock, see controls.ts C4) does not.
 *   Rn  Explicit array sorts, declared per output by the scenario (SortRule), for arrays whose
 *       order the code does not fix.
 *
 * Output: keys sorted (code-point order) at every level, 2-space indent, LF, trailing newline.
 * The input is first passed through JSON.stringify/parse, i.e. exactly what Express would send.
 */
export type SortRule = {
  /** Register entry number, for the manifest. */
  register: string;
  /** Dotted path to the array; `*` matches every element of an array on the way. */
  path: string;
  /** Sort key, computed on the wire element BEFORE R1/R2 (so it must not rely on raw ids). */
  key: (el: unknown) => string;
  describe: string;
};

const OBJECT_ID = /^[0-9a-f]{24}$/;
const OBJECT_ID_IN_TEXT = /\b[0-9a-f]{24}\b/g;
const AUDIT_KEYS = new Set(["createdAt", "updatedAt"]);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

export type CanonicalReport = { idLabels: number; unknownIds: string[]; auditStamps: number; sorts: string[] };

export function canonicalize(
  value: unknown,
  ids: Map<string, string>,
  sorts: SortRule[] = [],
): { json: string; report: CanonicalReport } {
  const wire = JSON.parse(JSON.stringify(value ?? null));
  const report: CanonicalReport = { idLabels: 0, unknownIds: [], auditStamps: 0, sorts: [] };

  // Declared sorts first: labels (R1) are numbered by first appearance, so the order must be fixed before.
  for (const rule of sorts) {
    if (applySort(wire, rule.path.split("."), rule.key)) report.sorts.push(`${rule.register} ${rule.path}`);
  }

  // R2: collect audit stamps, rank them.
  const stamps = new Set<string>();
  walk(wire, (k, v) => {
    if (k !== null && AUDIT_KEYS.has(k) && typeof v === "string" && ISO.test(v)) stamps.add(v);
  });
  const rank = new Map([...stamps].sort().map((s, i) => [s, `t#${i + 1}`]));
  report.auditStamps = stamps.size;

  // R1: labels by first appearance, in canonical (sorted-key) walk order.
  const labels = new Map<string, string>();
  const perModel = new Map<string, number>();
  const label = (id: string) => {
    let l = labels.get(id);
    if (!l) {
      const model = ids.get(id);
      if (!model && !report.unknownIds.includes(id)) report.unknownIds.push(id);
      const m = model ?? "UnknownId";
      const n = (perModel.get(m) ?? 0) + 1;
      perModel.set(m, n);
      l = `${m}#${n}`;
      labels.set(id, l);
    }
    return l;
  };
  const transform = (v: unknown, key: string | null): unknown => {
    if (Array.isArray(v)) return v.map((x) => transform(x, null));
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as object).sort()) out[k] = transform((v as Record<string, unknown>)[k], k);
      return out;
    }
    if (typeof v === "string") {
      if (key !== null && AUDIT_KEYS.has(key) && rank.has(v)) return rank.get(v);
      if (OBJECT_ID.test(v)) return label(v);
      if (OBJECT_ID_IN_TEXT.test(v)) {
        OBJECT_ID_IN_TEXT.lastIndex = 0;
        return v.replace(OBJECT_ID_IN_TEXT, (m) => (ids.has(m) ? label(m) : m));
      }
    }
    return v;
  };
  const out = transform(wire, null);
  report.idLabels = labels.size;
  return { json: JSON.stringify(out, null, 2) + "\n", report };
}

function applySort(node: unknown, path: string[], key: (el: unknown) => string): number {
  if (path.length === 0) {
    if (!Array.isArray(node)) return 0;
    node.sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    return 1;
  }
  const [head, ...rest] = path;
  if (head === "*") {
    if (!Array.isArray(node)) return 0;
    return node.reduce((n: number, el) => n + applySort(el, rest, key), 0);
  }
  if (node && typeof node === "object" && head in (node as object)) {
    return applySort((node as Record<string, unknown>)[head], rest, key);
  }
  return 0;
}

function walk(v: unknown, visit: (key: string | null, value: unknown) => void, key: string | null = null): void {
  visit(key, v);
  if (Array.isArray(v)) v.forEach((x) => walk(x, visit, null));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, visit, k);
}
