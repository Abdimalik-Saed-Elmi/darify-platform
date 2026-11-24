import type { Prisma } from "@prisma/client";
import { SmsMessageSource } from "@prisma/client";
import prisma from "@/lib/prisma";
import { daysLate, receivableAgeBucket, type ReceivableAging } from "@/services/books/books-subledgers.service";
import { formatMoney } from "@/utils/money";
import { renderEmailTemplate } from "@/services/integration/email-template.service";
import { resolveSmsActorUserId } from "@/services/messaging/sms-actor";
import { sendSmsLogged } from "@/services/sms/sms-outbound.service";
import { isModuleUsable } from "@/middlewares/module-switch";
import { ownerLevyBalances } from "./levy-payments.service";

/**
 * Levy arrears (brief 8, section D): what each owner of an association still
 * owes, aged through the books ageing buckets (`receivableAgeBucket` /
 * `daysLate` in books-subledgers.service.ts, the Tenant Receivable's current /
 * 1-30 / 31-60 / over 60; amendment A5), and the chase: an SMS reminder through
 * the platform SMS sender (`sendSmsLogged`) and template mechanism
 * (`renderEmailTemplate` placeholders, as PM's invoice reminder SMS). Behind
 * the assoc module switch. No new sender.
 */

type Db = Prisma.TransactionClient;

/** Minor units by the books ageing buckets; `overdue` = everything but `current`. */
export type LevyAgeing = ReceivableAging & { total: number; overdue: number };

/** Age integer minor-unit amounts with the books buckets as of `asOf`. */
export function ageLevyAmounts(items: readonly { amountMinor: number; dueDate: Date }[], asOf: Date): LevyAgeing {
  const out: LevyAgeing = { current: 0, d1_30: 0, d31_60: 0, d60plus: 0, total: 0, overdue: 0 };
  for (const item of items) {
    if (!Number.isInteger(item.amountMinor)) throw new Error(`Amount ${item.amountMinor} is not a whole number of minor units`);
    const bucket = receivableAgeBucket(daysLate(item.dueDate, asOf));
    out[bucket] += item.amountMinor;
    out.total += item.amountMinor;
    if (bucket !== "current") out.overdue += item.amountMinor;
  }
  return out;
}

export type LevyArrearsRow = {
  personId: string;
  name: string;
  phone: string | null;
  openLevies: number;
  oldestDue: Date | null;
  daysPastDue: number;
  /** Minor units owed, by age; `overdue` = past due only. */
  buckets: LevyAgeing;
  /** Paid beyond what was owed and held for the owner (a liability). Not netted against `buckets`. */
  ownerCreditMinor: number;
};

export async function levyArrears(
  db: Db,
  input: { companyId: string; associationId: string; asOf?: Date },
): Promise<{ asOf: Date; rows: LevyArrearsRow[]; totals: LevyAgeing; ownerCreditMinor: number }> {
  const asOf = input.asOf ?? new Date();
  const balances = await ownerLevyBalances(db, input);
  const byPerson = new Map<string, typeof balances>();
  for (const b of balances) {
    if (b.remainingMinor <= 0) continue;
    byPerson.set(b.levy.personId, [...(byPerson.get(b.levy.personId) ?? []), b]);
  }
  const credits = await db.levyPayment.findMany({
    where: { companyId: input.companyId, associationId: input.associationId, status: "PAID", overpaymentMinor: { gt: 0 } },
    select: { personId: true, overpaymentMinor: true },
  });
  const creditBy = new Map<string, number>();
  for (const c of credits) creditBy.set(c.personId, (creditBy.get(c.personId) ?? 0) + c.overpaymentMinor);

  const personIds = [...new Set([...byPerson.keys(), ...creditBy.keys()])];
  const persons = personIds.length
    ? await db.person.findMany({ where: { companyId: input.companyId, id: { in: personIds } }, select: { id: true, name: true, phone: true } })
    : [];
  const personById = new Map(persons.map((p) => [p.id, p]));

  const rows: LevyArrearsRow[] = personIds.map((personId) => {
    const open = byPerson.get(personId) ?? [];
    const oldest = open.reduce<Date | null>((m, b) => (!m || b.levy.dueDate < m ? b.levy.dueDate : m), null);
    const p = personById.get(personId);
    return {
      personId,
      name: p?.name?.trim() || "Unnamed owner",
      phone: p?.phone?.trim() || null,
      openLevies: open.length,
      oldestDue: oldest,
      daysPastDue: oldest ? Math.max(0, daysLate(oldest, asOf)) : 0,
      buckets: ageLevyAmounts(open.map((b) => ({ amountMinor: b.remainingMinor, dueDate: b.levy.dueDate })), asOf),
      ownerCreditMinor: creditBy.get(personId) ?? 0,
    };
  });
  rows.sort((a, b) => b.buckets.overdue - a.buckets.overdue || b.buckets.total - a.buckets.total || a.personId.localeCompare(b.personId));
  const totals = ageLevyAmounts(
    [...byPerson.values()].flat().map((b) => ({ amountMinor: b.remainingMinor, dueDate: b.levy.dueDate })),
    asOf,
  );
  return { asOf, rows, totals, ownerCreditMinor: [...creditBy.values()].reduce((s, v) => s + v, 0) };
}

/** `SmsMessage.relatedEntityType` of a levy reminder (relatedEntityId = Association.id). */
export const RELATED_ENTITY_ASSOCIATION = "ASSOC_ASSOCIATION";

/** Default SMS, in the placeholder syntax of PM's reminder templates. */
export const LEVY_REMINDER_SMS_TEMPLATE =
  "Hi {name}, levy reminder: {amount} is overdue for {association} (oldest due {dueDate}). Please pay at your earliest convenience. - {company}";

export type LevyReminderResult = {
  status: "SENT" | "SKIPPED_MODULE_OFF";
  results: { personId: string; success: boolean; skipped?: "NO_PHONE"; error?: string }[];
};

export type LevyReminderDeps = {
  send?: typeof sendSmsLogged;
  isModuleOn?: (companyId: string) => Promise<boolean> | boolean;
};

/**
 * Send an SMS to every owner of the association with an overdue balance (at
 * least `minDaysPastDue` days, default 1). Refuses nothing silently: each owner
 * gets a result line. Nothing is sent while the assoc module is off.
 */
export async function sendLevyArrearsReminders(
  input: { companyId: string; associationId: string; asOf?: Date; createdById?: string | null; minDaysPastDue?: number; template?: string },
  deps: LevyReminderDeps = {},
): Promise<LevyReminderResult> {
  // brief 9 integration (SW-c): the per-Company switch, read from the Entitlement store (layers 0 and 1),
  // not the deployment switch alone. A reminder acts for the Module, so it needs write use (ADR-008).
  const isOn = deps.isModuleOn ?? ((companyId: string) => isModuleUsable("assoc", companyId, "write"));
  if (!(await isOn(input.companyId))) return { status: "SKIPPED_MODULE_OFF", results: [] };
  const send = deps.send ?? sendSmsLogged;
  const db = prisma as unknown as Db;

  const association = await db.association.findFirst({ where: { id: input.associationId, companyId: input.companyId, isDeleted: false } });
  if (!association) throw new Error("Association not found");
  const company = await db.company.findFirst({ where: { id: input.companyId }, select: { name: true, currency: true } });
  const arrears = await levyArrears(db, input);
  const min = input.minDaysPastDue ?? 1;
  const actor = await resolveSmsActorUserId(input.companyId, input.createdById);

  const results: LevyReminderResult["results"] = [];
  for (const row of arrears.rows) {
    if (row.buckets.overdue <= 0 || row.daysPastDue < min) continue;
    if (!row.phone) {
      results.push({ personId: row.personId, success: false, skipped: "NO_PHONE" });
      continue;
    }
    if (!actor) {
      results.push({ personId: row.personId, success: false, error: "No admin user available to send SMS" });
      continue;
    }
    const body = renderEmailTemplate(
      input.template ?? LEVY_REMINDER_SMS_TEMPLATE,
      {
        name: row.name,
        amount: formatMoney(row.buckets.overdue / 100, company?.currency),
        association: association.name,
        dueDate: row.oldestDue ? row.oldestDue.toISOString().slice(0, 10) : "",
        daysPastDue: row.daysPastDue,
        company: company?.name ?? "",
      },
      { escape: false },
    );
    try {
      const sent = await send({
        companyId: input.companyId,
        createdById: actor,
        toPhoneRaw: row.phone,
        body,
        source: SmsMessageSource.MANUAL_NOTIFICATION,
        relatedEntityType: RELATED_ENTITY_ASSOCIATION,
        relatedEntityId: association.id,
      });
      results.push({ personId: row.personId, success: sent.status === "SENT", error: sent.failureReason ?? undefined });
    } catch (err) {
      results.push({ personId: row.personId, success: false, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { status: "SENT", results };
}
