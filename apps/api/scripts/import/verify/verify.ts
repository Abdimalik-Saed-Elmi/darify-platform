/*
 * Data import, step 5: may the new database be used? Seven checks of the finished import against the
 * prepared copy, and one answer. Both sides are only read.
 *
 * A check that could not run is never a pass. What the screen and report.json hold is names and counts;
 * the ids of rows and the amounts go to the private folder.
 */
import fs from "fs";
import { CannotStart, errorName, ReadOnlySource } from "../counts/read-only";
import { settled } from "../load/before";
import { identityOf, preparedCopy } from "../load/load";
import { noneLeft, type Found, type NoneLeftReport } from "../load/none-left";
import { readRules } from "../load/rules";
import { Stage, stageName } from "../load/stage";
import { DatabaseStopped } from "../load/target";
import { checkCounters, SERIES } from "./counters";
import { checkGuards } from "./guards";
import { shape, type Shape } from "./models";
import { localTarget, ReadOnlyTarget } from "./postgres";
import { aggregate, pairMembers, pairRows, type Note, type Pair } from "./rows";
import { checkSecrets } from "./secrets";
import { compareTotals } from "./totals";

const LONGEST_MS = 60 * 60 * 1000;

export interface VerifyOptions {
  stageUri: string | undefined;
  targetUrl: string | undefined;
  targetName: string | undefined;
  credentialsKey: string | undefined;
  rulesFile?: string;
  knownFields: readonly string[];
  knownMissing: readonly string[];
  /** The counts of the none-left check that were agreed beforehand. */
  expectFile?: string;
  progress: (line: string) => void;
  /** Writes one line to a file of the private folder. */
  note: Note;
  fault: (name: string, error: unknown) => void;
}
export interface Item {
  name: string;
  answer: "pass" | "stop" | "could not answer";
  /** What was compared. */
  facts: string[];
  /** Why it is not a pass. */
  wrong: string[];
  seconds: number;
}
export interface VerifyReport {
  items: Item[];
  models: Pair[];
  /** The none-left check's counts, in the form --expect takes. */
  noneLeft?: Counted;
  seconds: number;
}

const GROUPS = ["carried", "deleted", "unknown"] as const;
type Counted = Record<(typeof GROUPS)[number], Record<string, { rows: number; ids: number }>>;
const countedIn = (found: NoneLeftReport): Counted => {
  const byColumn = (list: readonly Found[]) =>
    Object.fromEntries(
      list
        .map(({ table, column, rows, ids }) => [`${table}.${column}`, { rows, ids }] as const)
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    );
  return {
    carried: byColumn(found.carried),
    deleted: byColumn(found.deleted),
    unknown: byColumn(found.unknown),
  };
};

function readExpected(file: string): Counted {
  let read: Partial<Counted> | null;
  try {
    read = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw new CannotStart("the --expect file could not be read as JSON");
  }
  const fits = GROUPS.every((group) => {
    const list = read?.[group];
    return (
      list &&
      typeof list === "object" &&
      Object.entries(list).every(
        ([name, n]) =>
          /^\w+\.\w+$/.test(name) && Number.isInteger(n?.rows) && Number.isInteger(n?.ids),
      )
    );
  });
  if (!fits)
    throw new CannotStart(
      "the --expect file must hold carried, deleted and unknown, as report.json shows them",
    );
  return read as Counted;
}

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const sum = (list: readonly Pair[], key: "read" | "landed" | "refused") =>
  list.reduce((total, p) => total + p[key], 0);

export async function verify(options: VerifyOptions): Promise<VerifyReport> {
  const started = Date.now();
  const { note } = options;
  const name = stageName(options.stageUri);
  const url = localTarget(options.targetUrl, options.targetName);
  const expected = options.expectFile ? readExpected(options.expectFile) : undefined;
  const { input, plans } = settled();
  const rules = readRules(options.rulesFile, plans);
  const known = Object.keys(input.declaration.takesDefault);
  const all: Shape = shape();

  // Opening it proves that the server is on this computer.
  const stage = await Stage.open(options.stageUri);
  let source: ReadOnlySource | undefined;
  let target: ReadOnlyTarget | undefined;
  try {
    source = await ReadOnlySource.open(options.stageUri!, { timeLimitMs: LONGEST_MS });
    if (source.database !== name) throw new CannotStart("the staging address is not clear");
    target = await ReadOnlyTarget.open(url);
    const [from, to] = [source, target];

    const items: Item[] = [];
    const check = async (
      title: string,
      work: (wrong: string[]) => Promise<string[]>,
    ): Promise<void> => {
      options.progress(title);
      const wrong: string[] = [];
      const began = Date.now();
      const add = (answer: Item["answer"], facts: string[]) =>
        items.push({ name: title, answer, facts, wrong, seconds: (Date.now() - began) / 1000 });
      try {
        const facts = await work(wrong);
        add(wrong.length ? "stop" : "pass", facts);
      } catch (error) {
        const ours = error instanceof CannotStart || error instanceof DatabaseStopped;
        if (!ours) options.fault(title, error);
        const why = ours
          ? (error as Error).message
          : `it ended with an error (${errorName(error)})`;
        // What was found before it ended is still found.
        const answer = wrong.length ? "stop" : "could not answer";
        wrong.push(`could not finish: ${why}`);
        add(answer, []);
      }
    };

    await check("The import that is checked", async () => {
      const { marker, hashes } = await preparedCopy(stage);
      const [run] = await to.view(async (ask) => {
        const [{ there }] = await ask<{ there: boolean }>(
          `SELECT to_regclass('data_import.run') IS NOT NULL AS there`,
        );
        return there
          ? ask<{ identity: string; status: string }>(
              `SELECT identity, status FROM data_import.run`,
            )
          : [];
      });
      if (run?.status !== "finished")
        throw new CannotStart("the target does not hold a finished import");
      const { knownFields, knownMissing } = options;
      if (run.identity !== identityOf(marker, hashes, input, rules, knownFields, knownMissing))
        throw new CannotStart(
          "the import was made from another copy, by another version of the importer, or with another --rules, --known-field or --known-missing than given here",
        );
      return ["finished, from this unchanged copy, by this version and these rules"];
    });

    const pairs: Pair[] = [];
    const inSource = new Map<string, number>();
    await check("1 Counts", async (wrong) => {
      for (const m of all.models.values()) {
        options.progress(`  ${m.table}`);
        const pair = await pairRows(from, to, m, known, all, note);
        pairs.push(pair);
        inSource.set(m.model, pair.read);
      }
      for (const join of all.joins) pairs.push(await pairMembers(from, to, join));
      for (const p of pairs) {
        const faults = [
          p.missing && `${plural(p.missing, "row")} missing`,
          p.extra && `${plural(p.extra, "row")} that should not be there`,
          p.duplicated && `${plural(p.duplicated, "row")} there twice`,
          p.refusedUnknown && `${plural(p.refusedUnknown, "refused row")} not in the source`,
          p.read !== p.landed + p.refused &&
            `${p.read} read is not ${p.landed} landed and ${p.refused} refused`,
        ].filter(Boolean);
        if (faults.length) wrong.push(`${p.table}: ${faults.join(", ")}`);
      }
      const full = await to.view((ask) =>
        ask<{ table: string; n: number }>(
          all.closed
            .map((t) => `SELECT '${t}' AS "table", count(*)::int AS n FROM "${t}"`)
            .join(" UNION ALL "),
        ),
      );
      for (const { table, n } of full)
        if (n) wrong.push(`${table}: ${plural(n, "row")}, and it must be empty`);
      return [
        `${pairs.length} tables: ${sum(pairs, "read")} read, ${sum(pairs, "landed")} landed, ${sum(pairs, "refused")} refused`,
        `${full.length} other tables are empty`,
      ];
    });

    await check("2 Refused rows", async (wrong) => {
      const list = await to.view((ask) =>
        ask<{ model: string; column: string; reason: never; n: number }>(
          `SELECT model, COALESCE(column_name, '') AS "column", reason, count(*)::int AS n
             FROM data_import.refusal GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`,
        ),
      );
      for (const { model, column, reason, n } of list)
        if (rules.action(model, column, reason) !== "leave-out")
          wrong.push(
            `${model}.${column || "(row)"}: ${n} refused (${reason}), under no written rule`,
          );
      return [`${list.reduce((total, r) => total + r.n, 0)} refused`];
    });

    let counted: Counted | undefined;
    await check("3 No old id left", async (wrong) => {
      const [found, notes] = [
        await noneLeft({ targetUrl: url, targetName: options.targetName }),
        await to.view(async (ask) => ({
          listed: await ask<{ model: string; n: number }>(
            `SELECT model, count(*)::int AS n FROM data_import.source_id GROUP BY model`,
          ),
          ids: (
            await ask<{ n: number }>(
              `SELECT count(DISTINCT lower(old_id))::int AS n FROM data_import.source_id`,
            )
          )[0].n,
        })),
      ];
      for (const f of found.left)
        wrong.push(
          `${f.table}.${f.column}: ${plural(f.ids, "old id")} in ${plural(f.rows, "row")}`,
        );
      const listed = new Map(notes.listed.map((l) => [l.model, l.n]));
      for (const m of all.models.values()) {
        let there = 0;
        for await (const { n } of aggregate(from, m.collection, [
          { $match: { _id: { $type: "objectId" } } },
          { $count: "n" },
        ]))
          there = n;
        const n = listed.get(m.model) ?? 0;
        if (n !== there)
          wrong.push(
            `${m.model}: the list of old ids to look for holds ${n}, and the source ${there}`,
          );
      }
      if (found.oldIds !== notes.ids)
        wrong.push(`${found.oldIds} old ids were looked for, and the source has ${notes.ids}`);
      counted = countedIn(found);
      const facts = [
        `${plural(found.oldIds, "old id")} looked for in ${found.columns} columns of ${found.tables} tables`,
      ];
      for (const group of GROUPS) {
        const now = counted[group];
        const agreed = expected?.[group];
        const ids = Object.values(now).reduce((total, f) => total + f.ids, 0);
        const state = agreed ? "compared with --expect" : ids ? "NOT YET AGREED" : "none";
        facts.push(`${group}: ${plural(ids, "id")}, ${state}`);
        for (const column of [
          ...new Set([...Object.keys(now), ...Object.keys(agreed ?? {})]),
        ].sort()) {
          const [a, b] = [now[column], agreed?.[column]].map((f) => f ?? { rows: 0, ids: 0 });
          facts.push(`  ${column}: ${a.ids} in ${plural(a.rows, "row")}`);
          if (agreed && (a.ids !== b.ids || a.rows !== b.rows))
            wrong.push(
              `${group}, ${column}: ${a.ids} in ${plural(a.rows, "row")}, and ${b.ids} in ${b.rows} were agreed`,
            );
        }
      }
      return facts;
    });

    await check("4a Money, row by row", async (wrong) => {
      if (inSource.size !== all.models.size)
        throw new CannotStart("the rows were not all read, see 1");
      for (const p of pairs) {
        for (const [column, n] of Object.entries(p.wrong))
          wrong.push(`${p.table}.${column}: ${plural(n, "row")} not equal to the source`);
        if (p.otherCompany)
          wrong.push(
            `${p.table}.company_id: ${plural(p.otherCompany, "row")} of another company than in the source`,
          );
      }
      const models = [...all.models.values()];
      const kinds = models.flatMap((m) => m.numbers).filter((n) => n.kind === "inside").length;
      const numbers = models.reduce((total, m) => total + m.numbers.length, 0);
      return [
        `${numbers - kinds} number columns, ${kinds} JSON and list columns, and the company of each row, exactly`,
      ];
    });

    await check("4b Money, totals per company", async (wrong) => {
      const t = await compareTotals(from, to, all, known, note);
      for (const d of t.differences)
        wrong.push(`${d.table}.${d.column}: ${plural(d.groups, "total")} not equal (${d.name})`);
      if (t.unbalanced)
        wrong.push(
          `journal_line: debits and credits are not equal in ${plural(t.unbalanced, "book")}`,
        );
      return [
        `${t.currencyColumns} currency columns, ${t.companies} companies, ${t.compared} totals on each side`,
      ];
    });

    await check("5 Indexes and constraints", async (wrong) => {
      const guards = await to.view(checkGuards);
      wrong.push(...guards.wrong);
      const company = all.models.get("Company")!;
      const here = new Map<string, string | null>();
      for await (const c of aggregate(from, company.collection, [
        { $project: { currentMembershipId: 1 } },
      ]))
        here.set(String(c._id), c.currentMembershipId ? String(c.currentMembershipId) : null);
      const there = await to.view((ask) =>
        ask<{ id: string; membership: string | null }>(
          `SELECT c.legacy_id AS id, m.legacy_id AS membership FROM "${company.table}" c
             LEFT JOIN "${all.models.get("CompanyMembership")!.table}" m ON m.id = c.current_membership_id`,
        ),
      );
      const other = there.filter((c) => (here.get(c.id) ?? null) !== c.membership).length;
      if (other)
        wrong.push(`company.current_membership_id: ${plural(other, "row")} not as in the source`);
      return [`${guards.compared} definitions as the newest migration leaves them`];
    });

    await check("6 Number counters", async (wrong) => {
      const found = await to.view((ask) => checkCounters(from, ask, all));
      wrong.push(...found.wrong);
      return [`${found.series} series of ${SERIES.length} kinds of number`];
    });

    await check("7 Stored credentials", async (wrong) => {
      const found = await to.view((ask) => checkSecrets(from, ask, all, options.credentialsKey));
      wrong.push(...found.wrong);
      return [`${plural(found.stored, "credential")} in ${found.columns} columns`];
    });

    return { items, models: pairs, noneLeft: counted, seconds: (Date.now() - started) / 1000 };
  } finally {
    await target?.close();
    await source?.close();
    await stage.close();
  }
}

/** One answer: a fault that was found stops, whatever could not be asked. */
export function verdictOf({ items }: VerifyReport): [string, number] {
  if (items.some((i) => i.answer === "stop")) return ["STOP", 1];
  if (!items.length || items.some((i) => i.answer !== "pass")) return ["COULD NOT ANSWER", 2];
  return ["GO", 0];
}
