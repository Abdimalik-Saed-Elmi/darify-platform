/*
 * Data import, step 3: what must hold before a single row is written. Anything here stops the import.
 */
import fs from "fs";
import path from "path";
import { countOverlappingRentInvoices } from "../../count-overlapping-rent-invoices";
import { checkDeclaration, idHints, loadOrder } from "../checks";
import { planInput } from "../counts/input";
import { buildPlan, countsOf, type Job, type Kind, type PlanInput } from "../counts/plan";
import { CannotStart, errorName } from "../counts/read-only";
import { runCounts } from "../counts/run";
import { siblingValues } from "../sibling-values";
import { rowPlans, type RowPlan } from "./rows";
import { MARKER, type Stage } from "./stage";

const API = path.join(__dirname, "..", "..", "..");
/** The counts of step 2 that a refused row cannot answer: the declaration itself does not fit. */
const STOPS: readonly Kind[] = [
  "collection",
  "field",
  "missing",
  "closed",
  "unknownKind",
  "unexpected",
];

/** A table made from a list of ids on another model. */
export interface JoinPlan {
  model: string;
  table: string;
  /** The model and the field that hold the list. */
  ownerModel: string;
  field: string;
  ownerColumn: string;
  memberModel: string;
  member: string;
  memberColumn: string;
}

export interface Settled {
  input: PlanInput;
  plans: Map<string, RowPlan>;
  joins: JoinPlan[];
  /** Every loaded model, parents first. */
  order: string[];
  /** Model -> table, for every PostgreSQL model. */
  tables: Map<string, string>;
}

let once: Settled | undefined;
/** The declaration, checked against the code as it is now, and what is made from it. */
export const settled = (): Settled => (once ??= settle());

function settle(): Settled {
  const input = planInput();
  const { declaration: d, postgres, prepared, enums } = input;
  const read = (...file: string[]) => fs.readFileSync(path.join(API, ...file), "utf8");
  const { verdicts } = JSON.parse(
    read("..", "..", "docs", "scripts", "money-verdicts", "verdicts.json"),
  );
  const problems = checkDeclaration({
    ...input,
    siblingValues: siblingValues(),
    verdicts: new Set(Object.keys(verdicts)),
    idHints: idHints(read("prisma", "schema.postgres.prisma")),
    // Who reviewed these two groups is the business of declaration.test.ts.
    reviewed: { notIds: Object.keys(d.notIds), evidence: Object.keys(d.evidence) },
  });
  if (problems.length)
    throw new CannotStart(`the declaration does not fit the schemas: ${problems[0]}`);

  const joins = Object.entries(d.tables.join).map(([model, { from, owner, member }]) => {
    const { collection, fields } = postgres.models.get(model)!;
    const field = (name: string) => fields.find((f) => f.name === name)!;
    const column = (name: string) => /@map\("(\w+)"\)/.exec(field(name).attributes)?.[1] ?? name;
    const [ownerModel, list] = from.split(".");
    return {
      model,
      table: collection,
      ownerModel,
      field: list,
      ownerColumn: column(owner),
      memberModel: fields.find((f) => f.relationFields?.includes(member))!.type,
      member,
      memberColumn: column(member),
    };
  });
  return {
    input,
    plans: rowPlans(d, postgres, prepared, enums),
    joins,
    order: loadOrder(d, postgres).order,
    tables: new Map([...postgres.models.values()].map((m) => [m.name, m.collection])),
  };
}

/** The checks ran, and what they found has to be put right or decided first. Nothing was loaded. */
export class NeedsADecision extends Error {}

/**
 * Two live invoices of one lease that bill the same days: PostgreSQL takes only one, and nothing here
 * may choose which. The application's own rule is asked, of the whole prepared copy.
 */
async function checkRentPeriods(stage: Stage): Promise<void> {
  let found: Awaited<ReturnType<typeof countOverlappingRentInvoices>>;
  try {
    found = await countOverlappingRentInvoices(stage.db);
  } catch (error) {
    throw new CannotStart(
      `the rent periods of the invoices could not be compared (${errorName(error)})`,
    );
  }
  if (!found.pairs.length) return;
  const leases = [...new Set(found.pairs.map((p) => p.leaseId))];
  throw new NeedsADecision(
    [
      `${found.pairs.length} pairs of live rent invoices bill the same days, on ${leases.length} leases; nothing was loaded.`,
      "Cancel the invoice that should not stand (count-overlapping-rent-invoices.ts names them), then copy again.",
      ...leases.map((id) => `  lease ${id}`),
    ].join("\n"),
  );
}

/** Nothing the declaration does not cover, nothing in a closed table, no rent billed twice. */
export async function checkSource(
  stage: Stage,
  input: PlanInput,
  knownFields: readonly string[],
  knownMissing: readonly string[],
): Promise<void> {
  const plan = buildPlan({ ...input, knownFields, knownMissing });
  if (knownMissing.some((name) => !plan.collections.includes(name)))
    throw new CannotStart("--known-missing does not name a collection that is copied");
  const jobs = plan.jobs.flatMap((job): Job[] => {
    if (job.do === "scan")
      return [{ ...job, checks: job.checks.filter((c) => STOPS.includes(c.count.kind)) }];
    // Links that name nothing are refused row by row; only a kind that nobody declared stops here.
    if (job.do === "sibling")
      return STOPS.includes(job.unknown.count.kind) ? [{ ...job, missing: [] }] : [];
    if (job.do === "collections") return [{ ...job, known: [...job.known, MARKER] }];
    return STOPS.includes(job.count.kind) ? [job] : [];
  });
  // What the scripts made must fit their schema as well.
  for (const model of Object.keys(input.declaration.tables.prepared)) {
    const { collection, fields } = input.prepared.models.get(model)!;
    jobs.push({
      do: "fields",
      count: { id: `field:${model}`, kind: "field", collection, label: model },
      collection,
      known: fields.map((f) => (f.name === "id" ? "_id" : f.name)),
      rows: [],
    });
  }
  const { results } = await runCounts(
    { ...plan, jobs, counts: jobs.flatMap(countsOf) },
    { uri: stage.uri, schemaSha: "", timeLimitMs: 60 * 60 * 1000 },
  );
  const bad = results.filter((r) => r.status !== "OK" && r.status !== "NO COLLECTION");
  if (!bad.length) return checkRentPeriods(stage);
  const lines = bad.map((r) => {
    const names = Object.keys(r.names ?? {}).join(", ");
    const hidden = r.namesNotShown ? `, ${r.namesNotShown} names not shown` : "";
    return `  ${r.id}: ${r.found ?? r.why}${names && ` (${names})`}${hidden}`;
  });
  // A check that did not run has given no answer: that is never a decision to take.
  const Why = bad.some((r) => r.status === "COULD NOT RUN") ? CannotStart : NeedsADecision;
  throw new Why(
    [
      "the prepared copy holds what the declaration does not cover; nothing was loaded:",
      ...lines,
    ].join("\n"),
  );
}
