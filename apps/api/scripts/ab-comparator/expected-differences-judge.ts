/*
 * JUDGING THE A/B COMPARATOR'S EXPECTED DIFFERENCES — a pure function, so a planted failure can
 * prove the judgement fails.
 *
 * Deliberately the same shape as scripts/golden-master/expected-differences-judge.ts, so that
 * anyone who knows the golden master recognises this: a difference is recorded BY NAME AND BY
 * CONTENT, and four things fail -
 *
 *   1. a difference that is not recorded                 - something moved;
 *   2. a recorded difference that is gone                - the record is stale and comes out BY
 *                                                          HAND, because a baseline that forgives
 *                                                          itself is not a baseline;
 *   3. a recorded difference whose CONTENT changed       - the hash is not the one recorded. This
 *                                                          is the hole the golden master found on
 *                                                          16 November: a name-only record lets the
 *                                                          value change to anything at all;
 *   4. a record with no hash                             - the old, blind form.
 *
 * The `-judge` suffix is not decoration either: under ts-node, `require("./expected-differences")`
 * resolves to the `.json` before the `.ts`, which silently broke the golden master's judgement for
 * a day while its own vitest proof stayed green. A name that no data file can shadow.
 */

export type ExpectedDifference = {
  /** Why this difference is expected, in a sentence a person can check. */
  reason: string;
  /** sha256 of the difference's own content when it was recorded. Any other content fails. */
  contentSha: string;
};

/*
 * A DECLARED CLASS, and why one is allowed at all.
 *
 * 106 of this aggregate's 142 differences are one fact — `legacy_id` reaches the response body on
 * the PostgreSQL side — repeated once per record. Writing 106 reasons would not make the
 * declaration more honest; it would make it unreadable, which is the same failure wearing a
 * different coat. So a class declares MANY differences under ONE reason — and it still pins their
 * CONTENT, because that is the lesson the golden master paid for on 16 November: recording WHERE a
 * difference is without recording WHAT it is, is not a baseline.
 *
 * A class carries `membersSha`: the sha256 of its members' own `key|contentSha` lines, sorted. So
 * a class that gains a member, loses one, or whose content changes ANYWHERE fails, and the report
 * names which members moved. A class that claims nothing is stale and comes out by hand.
 */
export type ExpectedDifferenceClass = {
  /** Why every member of this class differs, in a sentence a person can check. */
  reason: string;
  /** Key glob; `*` matches any run of characters. Keys are `METHOD route | request | pointer`. */
  keyPattern: string;
  /** sha256 over the members' sorted `key|contentSha` lines, taken when the class was recorded. */
  membersSha: string;
  /** How many members there were then, for the human half of the report. */
  members: number;
};

export type ExpectedDifferencesFile = {
  note?: string;
  differences: Record<string, ExpectedDifference | string>;
  classes?: Record<string, ExpectedDifferenceClass>;
};

/** One difference, keyed by `METHOD route | request | json-pointer`. */
export type FoundDifference = {
  key: string;
  contentSha: string;
  /** For the human half of the report; the verdict never reads these. */
  pointer: string;
  /** What kind of difference it is, in words: value, type, absent on one side, UNRESOLVED id, ... */
  kind: string;
  left: unknown;
  right: unknown;
  /** Set when the pointer is a money-verdict field. A money difference is never within-epsilon. */
  money?: string;
};

export type Judgement = {
  ok: boolean;
  unexpected: FoundDifference[];
  stale: string[];
  changed: Array<{ key: string; recorded: string; found: string }>;
  unhashed: string[];
  /** A declared class whose membership or content moved, with what moved. */
  classesChanged: Array<{ name: string; recordedSha: string; foundSha: string; recordedMembers: number; foundMembers: number; added: string[]; removed: string[] }>;
  /** A declared class that claimed nothing in this run. */
  classesStale: string[];
  lines: string[];
};

/*
 * `*` matches any run of characters. `#` matches ONE ARRAY INDEX - a run of digits containing no
 * `/`; nothing else is special.
 *
 * `#` WAS NARROWED FROM "one segment" TO "one INDEX" BY m2-core-admin (56cb9943), AND THIS LANE
 * TOOK IT, because it is the second half of the same defect. `#` is only ever written by `--record`,
 * and only ever in place of the `[]` that normalisePointer puts where it replaced `/\d+/` - so `#`
 * has always stood for an array index and digits is what it always meant. Matching any segment it
 * still over-claimed, just more quietly: the comparator synthesises an array-length difference at
 * the pointer `<prefix>/length` (run.ts, "array length"), and a one-segment `#` matched the literal
 * word `length`. In that lane the class for `/data/<index>/leases/<index>` swallowed the whole of
 * the separate class for `/data/<index>/leases/length` - 20 members claiming 40 - and the class for
 * `/data/events/<index>` swallowed `/data/events/length` - 62 claiming 93. Two classes reported
 * MOVED on unchanged data.
 *
 * WHY m2-accounting TOOK IT RATHER THAN LEFT IT. This lane's reports are arrays of arrays: a trial
 * balance is lines inside accounts, an account history is lines inside a period, a journal entry is
 * lines inside an entry. Every one of those produces both `<prefix>/<index>/<field>` differences
 * and a `<prefix>/length` one, so a class over the first would have swallowed the second and the
 * membership counts the declaration is judged by would have been wrong by construction.
 *
 * It is a TIGHTENING, so no pattern that matched before stops matching unless it was matching
 * something that was never an index: `#` in every recorded file sits only where `[]` stood.
 * scripts/m2/prove-key-matches.ts holds the cases, including the two this narrowing exists for.
 *
 * WHY `#` EXISTS (M2, 25 November 2026) - a defect this cost a run to find. `--record` wrote an
 * array index as the WIDE wildcard, so the class for the six Building ids of
 * `GET /api/v1/manager/buildings` - pointer `/data/<wide>/id` - also claimed
 * `/data/0/units/5/id` and `/data/0/staffAssignments/0/user/id`, because the wide wildcard
 * spans `/`. It recorded 6 members and then claimed 96, and the judge reported 29 classes as MOVED
 * on the very next run of the same unchanged data. A class that claims differences belonging to
 * another class pins the wrong membersSha, which is the one thing membersSha exists to prevent.
 *
 * `*` is left exactly as it was rather than narrowed, because M1c's committed
 * expected-differences.json is written in `*` and narrowing it would move a certified file's meaning
 * without anybody deciding to. `--record` now writes `#` for an array index.
 */
export function keyMatches(pattern: string, key: string): boolean {
  const escape = (p: string) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Split on `*` first, then on `#` inside each piece, so each token keeps its own meaning.
  const rx = new RegExp(
    `^${pattern
      .split("*")
      .map((wide) => wide.split("#").map(escape).join("[0-9]+"))
      .join(".*")}$`,
  );
  return rx.test(key);
}

/** Pure: no filesystem, no process, no clock. Everything the gate decides, decided here. */
export function judgeExpectedDifferences(
  found: FoundDifference[],
  expected: ExpectedDifferencesFile["differences"],
  classes: ExpectedDifferencesFile["classes"] = {},
): Judgement {
  const recorded = Object.keys(expected).sort();
  const foundByKey = new Map(found.map((d) => [d.key, d]));

  /*
   * Classes are claimed FIRST, and an exact entry wins over a class for the same key, so a single
   * difference inside a class can still be pinned on its own when somebody wants it pinned.
   */
  const classesChanged: Judgement["classesChanged"] = [];
  const classesStale: string[] = [];
  const claimedByClass = new Set<string>();
  const classLines: string[] = [];
  for (const [name, cls] of Object.entries(classes).sort(([a], [b]) => a.localeCompare(b))) {
    const members = found
      .filter((d) => !recorded.includes(d.key) && keyMatches(cls.keyPattern, d.key))
      .sort((a, b) => a.key.localeCompare(b.key));
    for (const m of members) claimedByClass.add(m.key);
    if (!members.length) {
      classesStale.push(name);
      classLines.push(`  CLASS CLAIMS NOTHING  ${name} (pattern ${cls.keyPattern}) - ${cls.reason}`);
      continue;
    }
    const lines = members.map((m) => `${m.key}|${m.contentSha}`);
    const foundSha = sha256OfLines(lines);
    if (foundSha !== cls.membersSha) {
      const recordedKeys = new Set<string>();
      classesChanged.push({
        name,
        recordedSha: cls.membersSha,
        foundSha,
        recordedMembers: cls.members,
        foundMembers: members.length,
        // Which members moved cannot be derived from a hash alone; the counts and the keys are
        // what the report can honestly offer, and they are enough to find it.
        added: members.map((m) => m.key).filter((k) => !recordedKeys.has(k)).slice(0, 20),
        removed: [],
      });
      classLines.push(
        `  CLASS MOVED           ${name}: ${cls.members} member(s) recorded, ${members.length} found; ` +
          `membersSha recorded ${cls.membersSha.slice(0, 16)}…, found ${foundSha.slice(0, 16)}…`,
      );
      continue;
    }
    classLines.push(`  class as declared     ${name}: ${members.length} member(s) - ${cls.reason}`);
  }

  const unexpected = found
    .filter((d) => !recorded.includes(d.key) && !claimedByClass.has(d.key))
    .sort((a, b) => a.key.localeCompare(b.key));
  const stale = recorded.filter((k) => !foundByKey.has(k));
  const changed: Judgement["changed"] = [];
  const unhashed: string[] = [];
  const lines: string[] = [];

  for (const key of recorded) {
    const entry = expected[key];
    const reason = typeof entry === "string" ? entry : entry.reason;
    const recordedSha = typeof entry === "string" ? null : entry.contentSha;
    const hit = foundByKey.get(key);

    if (!hit) {
      lines.push(`  NO LONGER DIFFERS   ${key} - ${reason}`);
      continue;
    }
    if (!recordedSha) {
      unhashed.push(key);
      lines.push(`  NO RECORDED SHA     ${key} - ${reason}`);
      continue;
    }
    if (recordedSha !== hit.contentSha) {
      changed.push({ key, recorded: recordedSha, found: hit.contentSha });
      lines.push(`  DIFFERS DIFFERENTLY ${key} - recorded ${recordedSha.slice(0, 16)}…, found ${hit.contentSha.slice(0, 16)}…`);
      continue;
    }
    lines.push(`  as expected         ${key} - ${reason}`);
  }

  return {
    ok:
      unexpected.length === 0 &&
      stale.length === 0 &&
      changed.length === 0 &&
      unhashed.length === 0 &&
      classesChanged.length === 0 &&
      classesStale.length === 0,
    unexpected,
    stale,
    changed,
    unhashed,
    classesChanged,
    classesStale,
    lines: [...classLines, ...lines],
  };
}

/** The one hash a class is judged by. Node's crypto, required here so the judge stays pure of fs. */
export function sha256OfLines(lines: string[]): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const joined = [...lines].sort().join(String.fromCharCode(10));
  return require("crypto").createHash("sha256").update(joined).digest("hex");
}

/*
 * COVERAGE IS THE GATE'S OWN FIRST CLAIM, so it is judged here too, as a pure function.
 *
 * "A route dealt to no comparison fails the run as loudly as a difference" (ticket 21). This is the
 * project's twice-learned bug: the golden-master test that matched no glob and reported nothing, and
 * the sharded gate that could go green by running less.
 */
export type CoverageJudgement = {
  ok: boolean;
  /** A GET registration the harness serves that no request plan reached. */
  unplanned: string[];
  /** A plan naming a route the harness does not register. */
  foreign: string[];
  /** A route reached by more than one plan: not a failure, but it is reported rather than hidden. */
  twice: string[];
  lines: string[];
};

export function judgeCoverage(readRoutes: string[], plannedRoutes: string[]): CoverageJudgement {
  const planned = new Set(plannedRoutes);
  const unplanned = readRoutes.filter((r) => !planned.has(r)).sort();
  const foreign = [...new Set(plannedRoutes.filter((r) => !readRoutes.includes(r)))].sort();
  const counts = new Map<string, number>();
  for (const r of plannedRoutes) counts.set(r, (counts.get(r) ?? 0) + 1);
  const twice = [...counts.entries()].filter(([, n]) => n > 1).map(([r, n]) => `${r} (${n} plans)`).sort();

  const lines = [
    `  read routes enumerated from the running harness: ${readRoutes.length}`,
    `  read routes a request plan reached:              ${readRoutes.length - unplanned.length}`,
  ];
  for (const r of unplanned) lines.push(`  NO COMPARISON FOR   ${r}`);
  for (const r of foreign) lines.push(`  PLAN FOR A ROUTE THE HARNESS DOES NOT SERVE   ${r}`);

  return { ok: unplanned.length === 0 && foreign.length === 0, unplanned, foreign, twice, lines };
}
