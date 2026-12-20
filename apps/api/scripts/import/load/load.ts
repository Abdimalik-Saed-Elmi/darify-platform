/*
 * Data import, step 3, third stage: the prepared copy into PostgreSQL, parents before children, with
 * every index and constraint in place. PostgreSQL is the judge: a row it does not take is refused and
 * listed, and what names it is refused with it. For every model, rows read = rows landed + refused.
 */
import { createHash } from "crypto";
import { BSON } from "mongodb";
import { CannotStart } from "../counts/read-only";
import { checkSource, settled, type JoinPlan, type Settled } from "./before";
import { hexOf, oldIdOf, convert, idsToLookUp, NotCovered } from "./rows";
import type { Column, Kept, Known, Refusal, RowPlan, SourceRow } from "./rows";
import { newId } from "./ids";
import { readRules, type Rules } from "./rules";
import type { PlanInput } from "../counts/plan";
import { Stage, type Marker } from "./stage";
import { insertRows, keptRows, noteIds, noteKept, noteRefusals, refusals, Target } from "./target";
import type { Sql } from "./target";

/** Goes up when the same copy would load differently, so that two versions never share a target. */
const VERSION = 1;
const IDS_AT_ONCE = 20_000;
/** The text of one statement stays well under what one message to PostgreSQL may hold. */
const MOST_BYTES = 8_000_000;
/** A JSON text of ids as a list; `n` is the number of the value. */
const listOf = (n: number) => `(SELECT json_array_elements_text($${n}::text::json))`;

export interface LoadOptions {
  stageUri: string | undefined;
  targetUrl: string | undefined;
  /** The target's name as the person running this typed it. */
  targetName: string | undefined;
  rulesFile?: string;
  knownFields?: readonly string[];
  knownMissing?: readonly string[];
  /** Rows in one transaction. */
  batch?: number;
  progress?: (line: string) => void;
}
export interface ModelResult {
  model: string;
  read: number;
  landed: number;
  refused: number;
  checksum: string;
  ms: number;
}
export interface LoadReport {
  models: ModelResult[];
  refusals: Refusal[];
  kept: Kept[];
  /** Refusals that no written rule covers. The import does not pass while there are any. */
  uncovered: number;
  wroteNothing: boolean;
  /** For a field named as known: its values, and how many rows hold each. */
  knownFields: Record<string, Record<string, number>>;
  seconds: number;
}

/** The numbers do not add up, or a table is not what was written. Never to be explained away. */
export class DoesNotAddUp extends Error {}
function addsUp(what: string, read: number, landed: number, refused: number): void {
  if (read !== landed + refused)
    throw new DoesNotAddUp(`${what}: ${read} read is not ${landed} landed and ${refused} refused`);
}

/** What an import was made from: one hash, so it says that something differs and not what. */
export function identityOf(
  marker: Marker,
  hashes: string,
  input: PlanInput,
  rules: Rules,
  knownFields: readonly string[],
  knownMissing: readonly string[],
): string {
  const run = [VERSION, marker.runId, hashes, input.declaration, rules.list];
  return createHash("sha256")
    .update(JSON.stringify([...run, [...knownFields].sort(), [...knownMissing].sort()]))
    .digest("hex");
}

/** The prepared copy, and proof that nothing changed it since. */
export async function preparedCopy(stage: Stage): Promise<{ marker: Marker; hashes: string }> {
  const marker = await stage.marker();
  if (marker?.status !== "prepared")
    throw new CannotStart("the staging copy has not been through the prepare stage");
  const hashes = JSON.stringify(Object.entries(await stage.hashes()).sort());
  if (hashes !== JSON.stringify(Object.entries(marker.prepared!).sort()))
    throw new CannotStart("the staging copy has changed since it was prepared");
  return { marker, hashes };
}

export async function load(options: LoadOptions): Promise<LoadReport> {
  const started = Date.now();
  const ready = settled();
  const { input, plans, tables } = ready;
  const rules = readRules(options.rulesFile, plans);
  const knownFields = options.knownFields ?? [];
  const knownMissing = options.knownMissing ?? [];
  if (knownFields.some((f) => !input.declaration.tables.live.includes(f.split(".")[0])))
    throw new CannotStart("--known-field does not name a collection that is copied");
  const stage = await Stage.open(options.stageUri);
  let target: Target | undefined;
  try {
    const { marker, hashes } = await preparedCopy(stage);
    await checkSource(stage, input, knownFields, knownMissing);

    target = await Target.open(options.targetUrl, options.targetName);
    await target.checkGuards(input.postgres, input.ddl);
    const identity = identityOf(marker, hashes, input, rules, knownFields, knownMissing);
    const state = await target.begin(identity, [...tables.values()]);
    const loader = new Loader(stage, target, ready, rules, options);
    if (state !== "finished") await loader.run();

    const models = await loader.proved();
    for (const m of models) addsUp(m.model, m.read, m.landed, m.refused);
    const refused = await refusals(target);
    if (models.length !== ready.order.length) throw new DoesNotAddUp("a model was never loaded");
    if (models.reduce((sum, m) => sum + m.refused, 0) !== refused.length)
      throw new DoesNotAddUp("the list of refused rows is not complete");
    const leftOut = (r: Refusal) => rules.action(r.model, r.column ?? "", r.reason) === "leave-out";
    return {
      models,
      refusals: refused,
      kept: await keptRows(target),
      uncovered: refused.filter((r) => !leftOut(r)).length,
      wroteNothing: state === "finished",
      knownFields: await valuesOf(stage, plans, knownFields),
      seconds: (Date.now() - started) / 1000,
    };
  } finally {
    await target?.close();
    await stage.close();
  }
}

/** A value is shown only when it is written like a name in a fixed list: anything else may be data. */
async function valuesOf(
  stage: Stage,
  plans: ReadonlyMap<string, RowPlan>,
  fields: readonly string[],
): Promise<LoadReport["knownFields"]> {
  const out: LoadReport["knownFields"] = {};
  for (const label of fields) {
    const [model, field] = label.split(".");
    const values: Record<string, number> = {};
    const groups = stage.db
      .collection(plans.get(model)!.collection)
      .aggregate([{ $group: { _id: `$${field}`, n: { $sum: 1 } } }]);
    for await (const { _id, n } of groups) {
      const isName = typeof _id === "string" && /^[A-Z][A-Z_]{0,39}$/.test(_id);
      const name = _id === null ? "(empty)" : isName ? _id : "(other)";
      values[name] = (values[name] ?? 0) + n;
    }
    out[label] = values;
  }
  return out;
}

/** An id column of a loaded table, and a model it may name. */
interface Edge {
  plan: RowPlan;
  column: Column;
  to: string;
}
interface Looked extends Known {
  companyOf(row: SourceRow): string | undefined;
}
interface Ready {
  row: Record<string, unknown>;
  kept: Kept[];
  source: SourceRow;
}

class Loader {
  readonly #batch: number;
  readonly #progress: (line: string) => void;
  /** Model -> its place in the order. */
  readonly #at: ReadonlyMap<string, number>;
  readonly #refused = new Map<string, Set<string>>();
  readonly #edges: readonly Edge[];

  constructor(
    private readonly stage: Stage,
    private readonly target: Target,
    private readonly ready: Settled,
    private readonly rules: Rules,
    options: LoadOptions,
  ) {
    this.#batch = options.batch ?? 1000;
    this.#progress = options.progress ?? (() => undefined);
    this.#at = new Map(ready.order.map((m, i) => [m, i]));
    const targets = ({ link }: Column) =>
      link?.target ? [link.target] : [...new Set(Object.values(link?.to ?? {}).flat())];
    this.#edges = [...ready.plans.values()].flatMap((plan) =>
      plan.columns.flatMap((column) =>
        targets(column)
          .filter((to) => ready.plans.has(to))
          .map((to) => ({ plan, column, to })),
      ),
    );
  }

  #rows(plan: RowPlan) {
    return this.stage.db
      .collection<SourceRow>(plan.collection)
      .find({}, { sort: { _id: 1 }, batchSize: this.#batch });
  }
  #isRefused = (model: string, oldId: string) => this.#refused.get(model)?.has(oldId) ?? false;
  #remember(list: readonly Refusal[]): void {
    for (const { model, oldId, item } of list) {
      if (item) continue;
      if (!this.#refused.has(model)) this.#refused.set(model, new Set());
      this.#refused.get(model)!.add(oldId);
    }
  }

  /** What was noted for each model, after proving that its table is still exactly that. */
  async proved(): Promise<ModelResult[]> {
    const models = await this.target.query<ModelResult>(
      `SELECT model, rows_read AS read, rows_landed AS landed, rows_refused AS refused, checksum, ms
         FROM data_import.model`,
    );
    for (const m of models) {
      const now = await this.target.fingerprint(this.ready.tables.get(m.model)!);
      if (now.rows !== m.landed || now.checksum !== m.checksum)
        throw new DoesNotAddUp(`${m.model}: the table is not what the import wrote`);
    }
    return models.sort((a, b) => this.#at.get(a.model)! - this.#at.get(b.model)!);
  }

  async run(): Promise<void> {
    const { order, plans } = this.ready;
    await this.#listSourceIds();
    const done = new Set((await this.proved()).map((m) => m.model));
    await this.#clear(order.filter((m) => !done.has(m)));
    this.#remember(await refusals(this.target));
    for (const model of order) {
      const plan = plans.get(model);
      // The tables made from lists have no plan; they are filled at the end.
      if (plan && !done.has(model)) await this.#loadModel(plan);
    }
    await this.#finish();
  }

  /** The old id of every row to import, so that a link to a missing row is known from the start. */
  async #listSourceIds(): Promise<void> {
    const [{ filled }] = await this.target.query<{ filled: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM data_import.source_id) AS filled`,
    );
    if (filled) return;
    this.#progress("listing the ids of the copy");
    await this.target.transaction(async (tx) => {
      for (const plan of this.ready.plans.values()) {
        let ids: string[] = [];
        for await (const row of this.#rows(plan).project({ _id: 1 })) {
          const id = oldIdOf(row);
          if (id) ids.push(id);
          if (ids.length < IDS_AT_ONCE) continue;
          await noteIds(tx, plan.model, ids);
          ids = [];
        }
        await noteIds(tx, plan.model, ids);
      }
      await tx.$executeRawUnsafe(`ANALYZE data_import.source_id`);
    });
  }

  /** A run that stopped was in the middle of one of these: it starts that model again. */
  async #clear(models: readonly string[]): Promise<void> {
    await this.target.transaction(async (tx) => {
      for (const model of [...models].reverse()) {
        await tx.$executeRawUnsafe(`DELETE FROM "${this.ready.tables.get(model)!}"`);
        for (const table of ["refusal", "kept"])
          await tx.$executeRawUnsafe(`DELETE FROM data_import.${table} WHERE model = $1`, model);
      }
    });
  }

  async #loadModel(plan: RowPlan): Promise<void> {
    const { model, table } = plan;
    const started = Date.now();
    let read = 0;
    let refused = 0;
    let rows: SourceRow[] = [];
    const write = async () => {
      if (rows.length) refused += await this.#loadBatch(plan, rows, read);
      read += rows.length;
      rows = [];
    };
    for await (const row of this.#rows(plan)) {
      rows.push(row);
      if (rows.length >= this.#batch) await write();
    }
    await write();
    const { rows: landed, checksum } = await this.target.fingerprint(table);
    addsUp(model, read, landed, refused);
    const there = await this.stage.db.collection(plan.collection).countDocuments();
    if (there !== read)
      throw new DoesNotAddUp(`${model}: ${read} read, and the copy holds ${there}`);
    const ms = Date.now() - started;
    await this.target.transaction((tx) =>
      noteModel(tx, { model, read, landed, refused, checksum, ms }),
    );
    this.#progress(`${model}: ${read} read, ${landed} landed, ${refused} refused, ${ms} ms`);
  }

  /** One transaction: the rows, and what is noted about them. Answers how many were refused. */
  async #loadBatch(plan: RowPlan, rows: readonly SourceRow[], before: number): Promise<number> {
    const { model, table } = plan;
    const columns = ["legacy_id", ...plan.columns.map((c) => c.column)];
    const known = await this.#look(plan, rows);
    const refused: Refusal[] = [];
    const ready: Ready[] = [];
    rows.forEach((source, i) => {
      const made = convert(plan, source, known, this.rules);
      if (made.refusal)
        refused.push({
          model,
          // An _id that is no ObjectId could be anything, a name included.
          oldId: oldIdOf(source) ?? `(not an ObjectId, row ${before + i + 1})`,
          companyOldId: known.companyOf(source),
          ...made.refusal,
        });
      else ready.push({ row: made.row, kept: made.kept, source });
    });
    await this.target.transaction(async (tx) => {
      for (const part of parts(ready)) {
        const values = part.map((r) => r.row);
        const answers = await insertRows(tx, table, columns, values);
        for (const { n, reason, guard, field } of answers) {
          const { source } = part[n];
          const column = plan.columns.find(
            (c) => c.column === field || guard === `${table}_${c.column}_fkey`.slice(0, 63),
          );
          const parentIsThere =
            reason === "missing-parent" && (await this.#isThere(column, source));
          refused.push({
            model,
            oldId: oldIdOf(source)!,
            companyOldId: known.companyOf(source),
            reason: parentIsThere ? "parent-refused" : reason,
            column: column?.name,
            index: guard,
          });
        }
        const out = new Set(answers.map((a) => a.n));
        const landed = part.filter((_r, n) => !out.has(n));
        await noteKept(
          tx,
          landed.flatMap((r) => r.kept),
        );
      }
      await noteRefusals(tx, refused);
    });
    this.#remember(refused);
    return refused.length;
  }

  /** For a link by name, not by id: is the record it names in the copy? Then that one was refused. */
  async #isThere(column: Column | undefined, source: SourceRow): Promise<boolean> {
    if (!column?.natural) return false;
    const { collection } = this.ready.plans.get(column.natural.model)!;
    const named = { [column.natural.field]: source[column.source] };
    return (await this.stage.db.collection(collection).countDocuments(named, { limit: 1 })) > 0;
  }

  /** What the conversion of these rows has to know, asked for all of them at once. */
  async #look(plan: RowPlan, rows: readonly SourceRow[]): Promise<Looked> {
    const ids = [...new Set(rows.flatMap((row) => idsToLookUp(plan, row)))];
    const found = ids.length
      ? await this.target.query<{ id: string; models: string[] }>(
          `SELECT old_id AS id, array_agg(model ORDER BY model) AS models
             FROM data_import.source_id WHERE old_id IN ${listOf(1)} GROUP BY old_id`,
          JSON.stringify(ids),
        )
      : [];
    const models = new Map(found.map((f) => [f.id, f.models]));

    const derived = plan.columns.find((c) => c.derived);
    const via = plan.columns.find((c) => derived && c.name === derived.derived!.via);
    const parents = new Map<string, { value: string; company: string }>();
    if (derived && via) {
      const parent = this.ready.plans.get(via.link!.target!)!;
      const take = parent.columns.find((c) => c.name === derived.derived!.take)!.column;
      const wanted = rows.flatMap((row) => hexOf(row[via.source]) ?? []);
      for (const p of await this.target.query<{ id: string; value: string; company: string }>(
        `SELECT p.legacy_id AS id, p."${take}" AS value, c.legacy_id AS company
           FROM "${parent.table}" p JOIN company c ON c.id = p.company_id
          WHERE p.legacy_id IN ${listOf(1)}`,
        JSON.stringify(wanted),
      ))
        parents.set(p.id, p);
    }
    const company = plan.columns.find((c) => c.name === "companyId" && !c.derived);
    return {
      modelsWith: (id) => models.get(id) ?? [],
      isRefused: this.#isRefused,
      isLater: (model) => this.#at.get(model)! >= this.#at.get(plan.model)!,
      fromParent: (_model, id) => parents.get(id)?.value,
      companyOf: (row) => {
        if (plan.model === "Company") return oldIdOf(row);
        if (company) return hexOf(row[company.source]);
        return via && parents.get(hexOf(row[via.source]) ?? "")?.company;
      },
    };
  }

  /**
   * The columns written empty, the rows whose target turned out to be refused, and the tables made
   * from lists: all in one transaction, so a run that is killed here does all of it again.
   */
  async #finish(): Promise<void> {
    this.#progress("second pass, tables made from lists, and checksums");
    await this.target.transaction(async (tx) => {
      const { values, withdrawn } = await this.#late(tx);
      await this.#withdraw(tx, withdrawn);
      for (const { plan, column, pairs } of values) {
        const left = pairs.filter(({ id }) => !this.#isRefused(plan.model, id));
        const set = await tx.$executeRawUnsafe(
          `UPDATE "${plan.table}" AS t SET "${column.column}" = v.value
             FROM json_to_recordset($1::text::json) AS v(id text, value text) WHERE t.legacy_id = v.id`,
          JSON.stringify(left),
        );
        if (set !== left.length)
          throw new DoesNotAddUp(`${plan.model}.${column.name}: ${left.length} to set, ${set} set`);
      }
      for (const join of this.ready.joins) await this.#join(tx, join);
      for (const model of this.ready.order) await this.#countAgain(tx, model);
      await tx.$executeRawUnsafe(
        `UPDATE data_import.run SET status = 'finished', finished_at = now()`,
      );
    });
  }

  async #countAgain(tx: Sql, model: string): Promise<void> {
    const { rows, checksum } = await this.target.fingerprint(this.ready.tables.get(model)!, tx);
    const [{ refused }] = await tx.$queryRawUnsafe<{ refused: number }[]>(
      `SELECT count(*)::int AS refused FROM data_import.refusal WHERE model = $1`,
      model,
    );
    const [{ read }] = await tx.$queryRawUnsafe<{ read: number }[]>(
      `UPDATE data_import.model SET rows_landed = $2::int, rows_refused = $3::int, checksum = $4
        WHERE model = $1 RETURNING rows_read AS read`,
      model,
      rows,
      refused,
      checksum,
    );
    addsUp(model, read, rows, refused);
  }

  /** What the second pass sets, and the landed rows that name a refused row which loaded later. */
  async #late(tx: Sql) {
    const values: { plan: RowPlan; column: Column; pairs: { id: string; value: string }[] }[] = [];
    const withdrawn: Refusal[] = [];
    for (const edge of this.#edges) {
      const { plan, column, to } = edge;
      if (this.#at.get(to)! < this.#at.get(plan.model)!) continue;
      if (!column.second) {
        withdrawn.push(...(await this.#naming(tx, edge, [...(this.#refused.get(to) ?? [])])));
        continue;
      }
      const emptied = new Set(
        (
          await tx.$queryRawUnsafe<{ id: string }[]>(
            `SELECT old_id AS id FROM data_import.kept WHERE model = $1 AND column_name = $2 AND kind = 'set-empty'`,
            plan.model,
            column.name,
          )
        ).map((k) => k.id),
      );
      const pairs: { id: string; value: string }[] = [];
      for await (const row of this.#rows(plan)) {
        const id = oldIdOf(row);
        const hex = hexOf(row[column.source]);
        if (!id || !hex || emptied.has(id) || this.#isRefused(plan.model, id)) continue;
        if (this.#isRefused(to, hex))
          withdrawn.push({
            model: plan.model,
            oldId: id,
            reason: "parent-refused",
            column: column.name,
            pointsTo: hex,
          });
        else pairs.push({ id, value: newId(to, hex) });
      }
      values.push({ plan, column, pairs });
    }
    return { values, withdrawn };
  }

  /** The landed rows that name one of these refused rows, as refusals of their own. */
  async #naming(tx: Sql, edge: Edge, oldIds: readonly string[]): Promise<Refusal[]> {
    const { plan, column, to } = edge;
    // A row without an ObjectId cannot be named by any link.
    const old = new Map(
      oldIds.filter((id) => !id.startsWith("(")).map((id) => [newId(to, id), id]),
    );
    if (!old.size) return [];
    const name = `t."${column.column}"`;
    const rows = await tx.$queryRawUnsafe<{ id: string; names: string }[]>(
      `SELECT t.legacy_id AS id, v.value AS names FROM json_array_elements_text($1::text::json) AS v(value)
         JOIN "${plan.table}" t ON ${column.isList ? `v.value = ANY(${name})` : `${name} = v.value`}`,
      JSON.stringify([...old.keys()]),
    );
    return rows.map(({ id, names }) => ({
      model: plan.model,
      oldId: id,
      reason: "parent-refused",
      column: column.name,
      pointsTo: old.get(names),
    }));
  }

  /** Takes back landed rows whose parent is refused, then everything that names them, children first. */
  async #withdraw(tx: Sql, first: readonly Refusal[]): Promise<void> {
    const all: Refusal[] = [];
    let next = first;
    while (next.length) {
      const fresh: Refusal[] = [];
      for (const refusal of next)
        if (!this.#isRefused(refusal.model, refusal.oldId)) {
          this.#remember([refusal]);
          fresh.push(refusal);
        }
      all.push(...fresh);
      const found: Refusal[] = [];
      for (const edge of this.#edges) {
        const gone = fresh.filter((r) => r.model === edge.to).map((r) => r.oldId);
        found.push(...(await this.#naming(tx, edge, gone)));
      }
      next = found;
    }
    for (const model of [...this.ready.order].reverse()) {
      const gone = all.filter((r) => r.model === model);
      if (!gone.length) continue;
      const { table, columns } = this.ready.plans.get(model)!;
      const ids = JSON.stringify(gone.map((r) => r.oldId));
      if (columns.some((c) => c.name === "companyId")) {
        const companies = await tx.$queryRawUnsafe<{ id: string; company: string }[]>(
          `SELECT t.legacy_id AS id, c.legacy_id AS company FROM "${table}" t
             JOIN company c ON c.id = t.company_id WHERE t.legacy_id IN ${listOf(1)}`,
          ids,
        );
        const of = new Map(companies.map((c) => [c.id, c.company]));
        for (const r of gone) r.companyOldId = of.get(r.oldId);
      } else if (model === "Company") for (const r of gone) r.companyOldId = r.oldId;
      await tx.$executeRawUnsafe(
        `DELETE FROM data_import.kept WHERE model = $2 AND old_id IN ${listOf(1)}`,
        ids,
        model,
      );
      const taken = await tx.$executeRawUnsafe(
        `DELETE FROM "${table}" WHERE legacy_id IN ${listOf(1)}`,
        ids,
      );
      if (taken !== gone.length)
        throw new DoesNotAddUp(`${model}: ${gone.length} rows to take back, ${taken} taken`);
    }
    await noteRefusals(tx, all);
  }

  /** One row for each member of each list; a member that cannot land is refused by itself. */
  async #join(tx: Sql, join: JoinPlan): Promise<void> {
    const started = Date.now();
    const { model, ownerModel, field, memberModel } = join;
    const ids = await tx.$queryRawUnsafe<{ id: string }[]>(
      `SELECT old_id AS id FROM data_import.source_id WHERE model = $1`,
      memberModel,
    );
    const there = new Set(ids.map((r) => r.id));
    const rows: Record<string, string>[] = [];
    const refused: Refusal[] = [];
    let read = 0;
    let place = 0;
    for await (const row of this.#rows(this.ready.plans.get(ownerModel)!)) {
      place += 1;
      const list = row[field];
      if (list === undefined || list === null) continue;
      if (!Array.isArray(list))
        throw new NotCovered(`${ownerModel}.${field} holds something that is not a list`);
      const oldId = oldIdOf(row);
      const seen = new Set<string>();
      for (const [i, value] of list.entries()) {
        read += 1;
        const hex = oldIdOf({ _id: value });
        const [reason, pointsTo]: [Refusal["reason"] | undefined, string?] =
          !oldId || this.#isRefused(ownerModel, oldId)
            ? ["parent-refused", oldId]
            : !hex
              ? ["bad-type"]
              : !there.has(hex)
                ? ["list-member-missing", hex]
                : this.#isRefused(memberModel, hex)
                  ? ["parent-refused", hex]
                  : seen.has(hex)
                    ? ["duplicate", hex]
                    : [undefined];
        if (!reason) {
          seen.add(hex!);
          rows.push({
            [join.ownerColumn]: newId(ownerModel, oldId!),
            [join.memberColumn]: newId(memberModel, hex!),
          });
        } else
          refused.push({
            model,
            oldId: oldId ?? `(not an ObjectId, row ${place})`,
            item: `${i + 1}: ${hex ?? "not an ObjectId"}`,
            companyOldId: hexOf(row.companyId ?? row.parentCompanyId),
            reason,
            column: join.member,
            pointsTo,
          });
      }
    }
    const answers = await insertRows(tx, join.table, [join.ownerColumn, join.memberColumn], rows);
    if (answers.length)
      throw new DoesNotAddUp(`${model}: PostgreSQL refused ${answers.length} rows of a list`);
    await noteRefusals(tx, refused);
    const ms = Date.now() - started;
    const landed = rows.length;
    await noteModel(tx, { model, read, landed, refused: refused.length, checksum: "", ms });
  }
}

const noteModel = (tx: Sql, m: ModelResult) =>
  tx.$executeRawUnsafe(
    `INSERT INTO data_import.model (model, rows_read, rows_landed, rows_refused, checksum, ms)
     VALUES ($1, $2::int, $3::int, $4::int, $5, $6::int)`,
    m.model,
    m.read,
    m.landed,
    m.refused,
    m.checksum,
    m.ms,
  );

function* parts(rows: readonly Ready[]): Generator<Ready[]> {
  let part: Ready[] = [];
  let bytes = 0;
  for (const row of rows) {
    const size = BSON.calculateObjectSize(row.source);
    if (part.length && bytes + size > MOST_BYTES) {
      yield part;
      part = [];
      bytes = 0;
    }
    part.push(row);
    bytes += size;
  }
  if (part.length) yield part;
}
