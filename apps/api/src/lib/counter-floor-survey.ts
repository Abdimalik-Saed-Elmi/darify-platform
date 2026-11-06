/**
 * Cutover survey: the M2/M3 counter floors, with a sanity bound (round 4 Q4-3;
 * BASELINE-CUTOVER-plan.md §2 A3/A4 and §4; brief 6 item 1).
 *
 * M2 and M3 create each Company's number counter on first use, starting at the
 * FLOOR: the highest number already issued in the counter's format
 * (src/services/financial/account-ledger.service.ts, receiptNumberFloor and
 * invoiceNumberFloor). A historical typo in that format (RCP-2025-40000 typed
 * against 600 receipts) would silently set the floor far above reality. This
 * survey derives every floor exactly as the code would, prints it next to the
 * Company's counts, FLAGS any floor that fails the bound below, and is not
 * clean while a flagged floor has no reviewed explanation.
 *
 * The bound (decision R5-A3-1):  flag when  floor > FLOOR_FACTOR * count + FLOOR_SLACK
 *  - RECEIPT: count = every FinancialPayment row of the Company, all years, all
 *    formats, deleted included. The pre-M2 generator was count + 1 over exactly
 *    those rows (no year filter), so an honest RCP-YYYY-N has N <= that count + 1.
 *  - INVOICE: count = the Company's invoices with the prefix INV-YY- (any
 *    format). The M3 counter is per year and sequential; only failed creates
 *    leave gaps.
 * The factor 2 absorbs gaps and lost rows up to half the count; the slack 10
 * stops tiny Companies being flagged for a handful of numbers. A slipped digit
 * multiplies a number by about 10, which the bound always catches once a
 * Company has more than a couple of rows.
 *
 * Read-only: it uses find and countDocuments only.
 */
import type { Db } from "mongodb";

export const FLOOR_FACTOR = 2;
export const FLOOR_SLACK = 10;

export type FloorKind = "RECEIPT" | "INVOICE";

/** The same parse as receiptNumberFloor: RCP-<4-digit year>-<digits>. */
const RECEIPT_FLOOR_FORMAT = /^RCP-(\d{4})-(\d+)$/;
/** The same parse as invoiceNumberFloor: INV-<2-digit year>-<exactly 6 digits>. Old 4-digit numbers never count. */
const INVOICE_FLOOR_FORMAT = /^INV-(\d{2})-(\d{6})$/;
const RECEIPT_PREFIX = /^RCP-(\d{4})-/;
const INVOICE_PREFIX = /^INV-(\d{2})-/;

export function receiptFloorPart(receiptNumber: unknown): { period: string; seq: number } | null {
  if (typeof receiptNumber !== "string") return null;
  const m = RECEIPT_FLOOR_FORMAT.exec(receiptNumber);
  return m ? { period: m[1], seq: Number(m[2]) } : null;
}

export function invoiceFloorPart(invoiceNumber: unknown): { period: string; seq: number } | null {
  if (typeof invoiceNumber !== "string") return null;
  const m = INVOICE_FLOOR_FORMAT.exec(invoiceNumber);
  return m ? { period: m[1], seq: Number(m[2]) } : null;
}

export type FloorRow = {
  companyId: string;
  kind: FloorKind;
  /** The counter's period: the 4-digit year for receipts, the 2-digit year for invoices. */
  period: string;
  /** What the code would start the counter at, if it were created now. */
  floor: number;
  /** Documents of this Company carrying this year prefix (any format). */
  periodCount: number;
  /** The count the bound is measured against (see the file comment). */
  boundCount: number;
  /** The existing DocumentNumberCounter's lastNumber, if the counter is already created. */
  counterLastNumber: number | null;
};

export const floorLimit = (boundCount: number) => FLOOR_FACTOR * boundCount + FLOOR_SLACK;
export const isFlagged = (row: Pick<FloorRow, "floor" | "boundCount">) => row.floor > floorLimit(row.boundCount);

export type NumberedDoc = { companyId: string; number: unknown };
export type CounterDoc = { companyId: string; kind: string; period: string; lastNumber: number };

/** Build the rows from plain documents. Pure, so it can be tested without a database. */
export function buildFloorRows(input: {
  payments: NumberedDoc[];
  invoices: NumberedDoc[];
  counters?: CounterDoc[];
}): FloorRow[] {
  const rows = new Map<string, FloorRow>();
  const paymentsPerCompany = new Map<string, number>();
  for (const p of input.payments) paymentsPerCompany.set(p.companyId, (paymentsPerCompany.get(p.companyId) ?? 0) + 1);
  const counters = new Map<string, number>();
  for (const c of input.counters ?? []) counters.set(`${c.companyId}|${c.kind}|${c.period}`, c.lastNumber);

  const row = (companyId: string, kind: FloorKind, period: string) => {
    const key = `${companyId}|${kind}|${period}`;
    let r = rows.get(key);
    if (!r) {
      r = { companyId, kind, period, floor: 0, periodCount: 0, boundCount: 0, counterLastNumber: counters.get(key) ?? null };
      rows.set(key, r);
    }
    return r;
  };

  for (const p of input.payments) {
    const prefix = typeof p.number === "string" ? RECEIPT_PREFIX.exec(p.number) : null;
    if (!prefix) continue;
    const r = row(p.companyId, "RECEIPT", prefix[1]);
    r.periodCount += 1;
    const part = receiptFloorPart(p.number);
    if (part && part.seq > r.floor) r.floor = part.seq;
  }
  for (const i of input.invoices) {
    const prefix = typeof i.number === "string" ? INVOICE_PREFIX.exec(i.number) : null;
    if (!prefix) continue;
    const r = row(i.companyId, "INVOICE", prefix[1]);
    r.periodCount += 1;
    const part = invoiceFloorPart(i.number);
    if (part && part.seq > r.floor) r.floor = part.seq;
  }
  for (const r of rows.values()) {
    r.boundCount = r.kind === "RECEIPT" ? paymentsPerCompany.get(r.companyId) ?? 0 : r.periodCount;
  }
  return [...rows.values()].sort(
    (a, b) => a.companyId.localeCompare(b.companyId) || a.kind.localeCompare(b.kind) || a.period.localeCompare(b.period),
  );
}

/** Read every number the floors are derived from. Read-only. */
export async function collectFloorRows(db: Db): Promise<FloorRow[]> {
  const id = (v: unknown) => String(v);
  const payments: NumberedDoc[] = [];
  for await (const d of db.collection("FinancialPayment").find({}, { projection: { _id: 0, companyId: 1, receiptNumber: 1 } })) {
    payments.push({ companyId: id(d.companyId), number: d.receiptNumber });
  }
  const invoices: NumberedDoc[] = [];
  for await (const d of db
    .collection("Invoice")
    .find({ invoiceNumber: { $regex: "^INV-\\d{2}-" } }, { projection: { _id: 0, companyId: 1, invoiceNumber: 1 } })) {
    invoices.push({ companyId: id(d.companyId), number: d.invoiceNumber });
  }
  const counters: CounterDoc[] = [];
  for await (const d of db
    .collection("DocumentNumberCounter")
    .find({}, { projection: { _id: 0, companyId: 1, kind: 1, period: 1, lastNumber: 1 } })) {
    counters.push({ companyId: id(d.companyId), kind: String(d.kind), period: String(d.period), lastNumber: Number(d.lastNumber) });
  }
  return buildFloorRows({ payments, invoices, counters });
}

/**
 * One reviewed explanation of a flagged floor. It names the floor it explains:
 * if the floor later moves, the explanation no longer matches and the floor is
 * flagged again. It holds no secrets: an id, numbers, a reason and a reviewer.
 */
export type FloorExplanation = {
  companyId: string;
  kind: FloorKind;
  period: string;
  floor: number;
  reason: string;
  reviewedBy: string;
};

export class ExplanationsFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExplanationsFileError";
  }
}

const OBJECT_ID = /^[0-9a-f]{24}$/;

/** Parse and validate the explanations file. Throws ExplanationsFileError. */
export function parseFloorExplanations(text: string): FloorExplanation[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new ExplanationsFileError(`not valid JSON: ${(err as Error).message}`);
  }
  const list = (data && typeof data === "object" && !Array.isArray(data) ? (data as { explanations?: unknown }).explanations : data) as unknown;
  if (!Array.isArray(list)) throw new ExplanationsFileError(`expected { "explanations": [ ... ] }`);
  return list.map((e, i) => {
    const at = `explanations[${i}]`;
    if (!e || typeof e !== "object") throw new ExplanationsFileError(`${at} is not an object`);
    const o = e as Record<string, unknown>;
    if (typeof o.companyId !== "string" || !OBJECT_ID.test(o.companyId)) throw new ExplanationsFileError(`${at}.companyId must be a 24-hex Company id`);
    if (o.kind !== "RECEIPT" && o.kind !== "INVOICE") throw new ExplanationsFileError(`${at}.kind must be "RECEIPT" or "INVOICE"`);
    const periodOk = o.kind === "RECEIPT" ? /^\d{4}$/ : /^\d{2}$/;
    if (typeof o.period !== "string" || !periodOk.test(o.period)) {
      throw new ExplanationsFileError(`${at}.period must be the ${o.kind === "RECEIPT" ? "4" : "2"}-digit year, as a string`);
    }
    if (typeof o.floor !== "number" || !Number.isSafeInteger(o.floor) || o.floor < 0) throw new ExplanationsFileError(`${at}.floor must be a whole number`);
    if (typeof o.reason !== "string" || o.reason.trim().length < 10) throw new ExplanationsFileError(`${at}.reason must say why (at least 10 characters)`);
    if (typeof o.reviewedBy !== "string" || !o.reviewedBy.trim()) throw new ExplanationsFileError(`${at}.reviewedBy must name who reviewed it`);
    return { companyId: o.companyId, kind: o.kind, period: o.period, floor: o.floor, reason: o.reason.trim(), reviewedBy: o.reviewedBy.trim() };
  });
}

export type FloorVerdict = "OK" | "EXPLAINED" | "FLAGGED";
export type JudgedFloorRow = FloorRow & { limit: number; verdict: FloorVerdict; explanation?: FloorExplanation };

/** Judge every row. `ok` is false while any flagged floor is unexplained. */
export function judgeFloors(rows: FloorRow[], explanations: FloorExplanation[]) {
  const used = new Set<FloorExplanation>();
  const judged: JudgedFloorRow[] = rows.map((r) => {
    const limit = floorLimit(r.boundCount);
    if (!isFlagged(r)) return { ...r, limit, verdict: "OK" };
    const explanation = explanations.find(
      (e) => e.companyId === r.companyId && e.kind === r.kind && e.period === r.period && e.floor === r.floor,
    );
    if (!explanation) return { ...r, limit, verdict: "FLAGGED" };
    used.add(explanation);
    return { ...r, limit, verdict: "EXPLAINED", explanation };
  });
  const unexplained = judged.filter((r) => r.verdict === "FLAGGED");
  /** Explanations that match no flagged floor: the floor moved, or it was never flagged. Reported, not fatal. */
  const unused = explanations.filter((e) => !used.has(e));
  return { rows: judged, unexplained, unused, ok: unexplained.length === 0 };
}
