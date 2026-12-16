/**
 * Golden-master harness: canonical JSON. Every transformation here is a mask-register entry
 * (docs/plans/PHASE-0-mask-register.md); nothing else is changed.
 *
 *   R1  ObjectIds -> `<collection>#<n>`, where n is the document's CREATION ORDINAL within its
 *       collection (its rank by _id in the database at the end of the run). The same entity has the
 *       same label in every file, and a reference redirected to another record changes its label.
 *       Also applied to ids embedded in strings.
 *   R2  `createdAt` / `updatedAt` values written by the harness (>= the frozen instant) ->
 *       `t#<rank>` among those stamps in the file. Earlier values (real stamps on a restored
 *       production snapshot) are compared raw.
 *   R3+ Declared tie-sorts (SortRule): the delivered array MUST already be ordered by the code's
 *       own primary key (the run fails if not); only rows that tie on it are re-ordered.
 *
 * Output: keys sorted (code-point order) at every level, 2-space indent, LF, trailing newline.
 * The input is first passed through JSON.stringify/parse, i.e. exactly what Express would send.
 */
export type SortRule = {
  /** Register entry number, for the manifest. */
  register: string;
  /** Dotted path to the array; `*` matches every element of an array on the way. */
  path: string;
  /** The code's own order, as an ascending string key (invert for descending). Asserted, not imposed. */
  primary: (el: unknown) => string;
  /** Tie-break within equal primary keys (natural keys only; never raw ids). */
  tie: (el: unknown) => string;
  describe: string;
};

const OBJECT_ID = /^[0-9a-f]{24}$/;
const OBJECT_ID_IN_TEXT = /\b[0-9a-f]{24}\b/g;
const AUDIT_KEYS = new Set(["createdAt", "updatedAt"]);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/**
 * A reference a provider client built from `Date.now()` plus a short random tail, at the frozen
 * instant. See R3 below for why it is masked rather than recorded.
 */
/*
 * The frozen instant is written out here rather than imported from ./controls, because that
 * import closed a CYCLE - controls reaches this module - and ts-node answered with
 * "Cannot access 'controls_1' before initialization", which killed the whole golden-master run.
 * It failed loudly rather than producing wrong output, which is the right way round.
 *
 * A copied constant is a constant that drifts, so `canonical-provider-ref.test.ts` holds this one
 * against the real `FROZEN_NOW_ISO` - the same join this repository already uses for the two
 * catch-up label maps and the two lists of quota basis names. A test may import both; this
 * module may not.
 */
const FROZEN_NOW_ISO_FOR_REF = "2025-03-18T09:00:00.000Z";
const PROVIDER_REF = new RegExp(`^${Date.parse(FROZEN_NOW_ISO_FOR_REF)}\\d{1,2}$`);

export type CanonicalReport = { idLabels: number; unknownIds: string[]; auditStamps: number; rawStamps: number; sorts: string[]; providerRefs: number };

/** ISO-string key for descending order: every digit inverted. */
export const desc = (iso: string) => iso.replace(/\d/g, (d) => String(9 - Number(d)));

export function canonicalize(
  value: unknown,
  labels: Map<string, string>,
  sorts: SortRule[] = [],
  harnessStampsFrom = "",
): { json: string; report: CanonicalReport } {
  const wire = JSON.parse(JSON.stringify(value ?? null));
  const report: CanonicalReport = { idLabels: 0, unknownIds: [], auditStamps: 0, rawStamps: 0, sorts: [], providerRefs: 0 };

  for (const rule of sorts) {
    const n = applySort(wire, rule.path.split("."), rule);
    if (n) report.sorts.push(`${rule.register} ${rule.path} (${n} array(s))`);
  }

  // R2: rank only harness-written stamps.
  const stamps = new Set<string>();
  const raw = new Set<string>();
  walk(wire, (k, v) => {
    if (k !== null && AUDIT_KEYS.has(k) && typeof v === "string" && ISO.test(v)) (v >= harnessStampsFrom ? stamps : raw).add(v);
  });
  const rank = new Map([...stamps].sort().map((s, i) => [s, `t#${i + 1}`]));
  report.auditStamps = stamps.size;
  report.rawStamps = raw.size;

  // R1: creation-ordinal labels.
  const used = new Set<string>();
  const label = (id: string) => {
    const l = labels.get(id);
    if (!l) {
      if (!report.unknownIds.includes(id)) report.unknownIds.push(id);
      return `UnknownId(${id})`;
    }
    used.add(id);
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
      /*
       * R3: A PROVIDER REFERENCE GENERATED AT THE FROZEN INSTANT (18 November 2026).
       *
       * `waafipay.service.ts` builds its invoice id as
       * `${Date.now()}${Math.floor(Math.random() * 100)}`. With the clock frozen the leading
       * milliseconds are constant and the tail comes from the seeded Math.random STREAM, which the
       * whole run shares - so any change anywhere that draws one more random number moves these ids,
       * and the golden master reports a difference in a file where no figure moved. It happened three
       * times in one day, and each answer was to re-record a sha that was going to move again.
       *
       * Masked for the same reason ObjectIds and audit stamps are: the value is generated, it says
       * nothing about our behaviour, and pinning it pins only the order in which unrelated code drew
       * random numbers. What the provider call actually asserts - the referenceId, the amount, the
       * currency, the description - is untouched and still pinned.
       *
       * Anchored on the frozen clock, not on a digit pattern, so it cannot reach a real figure: only
       * the frozen instant's milliseconds followed by one or two digits, which is exactly what that
       * generator emits and nothing else in this system produces.
       */
      if (PROVIDER_REF.test(v)) {
        report.providerRefs += 1;
        return "providerRef#frozen";
      }
      if (OBJECT_ID.test(v)) return label(v);
      if (OBJECT_ID_IN_TEXT.test(v)) {
        OBJECT_ID_IN_TEXT.lastIndex = 0;
        return v.replace(OBJECT_ID_IN_TEXT, (m) => (labels.has(m) ? label(m) : m));
      }
    }
    return v;
  };
  const out = transform(wire, null);
  report.idLabels = used.size;
  return { json: JSON.stringify(out, null, 2) + "\n", report };
}

function applySort(node: unknown, path: string[], rule: SortRule, at = ""): number {
  if (path.length === 0) {
    if (!Array.isArray(node)) return 0;
    const keys = node.map((el) => rule.primary(el));
    for (let i = 1; i < keys.length; i++) {
      if (keys[i - 1] > keys[i]) {
        throw new Error(`${rule.register}: ${rule.path}${at} is not in the code's primary order at row ${i}; the handler's ordering changed`);
      }
    }
    const indexed = node.map((el, i) => ({ el, p: keys[i], t: rule.tie(el), i }));
    indexed.sort((a, b) => (a.p < b.p ? -1 : a.p > b.p ? 1 : a.t < b.t ? -1 : a.t > b.t ? 1 : a.i - b.i));
    indexed.forEach((x, i) => (node[i] = x.el));
    return 1;
  }
  const [head, ...rest] = path;
  if (head === "*") {
    if (Array.isArray(node)) return node.reduce((n: number, el, i) => n + applySort(el, rest, rule, `${at}[${i}]`), 0);
    // #159 (R5): `*` also matches every value of an object, so a rule reaches outputs keyed by name.
    if (node && typeof node === "object") {
      return Object.keys(node as object).sort().reduce((n: number, k) => n + applySort((node as Record<string, unknown>)[k], rest, rule, `${at}[${JSON.stringify(k)}]`), 0);
    }
    return 0;
  }
  if (node && typeof node === "object" && head in (node as object)) {
    return applySort((node as Record<string, unknown>)[head], rest, rule, at);
  }
  return 0;
}

function walk(v: unknown, visit: (key: string | null, value: unknown) => void, key: string | null = null): void {
  visit(key, v);
  if (Array.isArray(v)) v.forEach((x) => walk(x, visit, null));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, visit, k);
}

/** R1 labels from the database: every document's rank by _id within its collection. */
/**
 * Collections whose documents take ANOTHER record's id as their own `_id` by design, so they are never
 * referred to by id themselves. They get no label: otherwise the record they shadow would be named after
 * them (Brief 16: pm_unit_letting_guards uses the Unit's id, and turned "Unit#41" into
 * "pm_unit_letting_guards#1" in every output that names that Unit).
 */
export const ID_SHADOWING_COLLECTIONS: ReadonlySet<string> = new Set(["pm_unit_letting_guards"]);

export async function labelsFromDatabase(url: string): Promise<Map<string, string>> {
  const { MongoClient } = await import("mongodb");
  const mc = new MongoClient(url);
  const labels = new Map<string, string>();
  try {
    await mc.connect();
    const db = mc.db();
    const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).sort();
    for (const name of names) {
      if (ID_SHADOWING_COLLECTIONS.has(name)) continue;
      let n = 0;
      for await (const d of db.collection(name).find({}, { projection: { _id: 1 } }).sort({ _id: 1 })) {
        labels.set(String(d._id), `${name}#${++n}`);
      }
    }
  } finally {
    await mc.close();
  }
  return labels;
}
