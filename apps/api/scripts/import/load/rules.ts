/*
 * Data import, step 3: the written rules, import-rules.json. Without a rule a row that PostgreSQL
 * cannot hold is refused and the import does not pass. A rule names one column and one reason, who
 * decided and when. Every row a rule touches is still listed.
 *
 *   [{ "model": "SmsMessage", "column": "tenantId", "reason": "missing-parent", "action": "set-empty",
 *      "why": "...", "decidedBy": "...", "date": "2026-12-31" }]
 */
import fs from "fs";
import { CannotStart } from "../counts/read-only";
import type { Reason, RowPlan } from "./rows";

export type Action =
  /** An optional link to a record that is not there is loaded empty. */
  | "set-empty"
  /** A value the source never recorded takes the column's standard value. */
  | "take-default"
  /** The row stays out, and the import may still pass. */
  | "leave-out";

export interface Rule {
  model: string;
  column: string;
  reason: Reason;
  action: Action;
  why: string;
  decidedBy: string;
  date: string;
}

/** Rows that may be left out by a rule: messages and logs. A row about money or a contract never is. */
export const MAY_BE_LEFT_OUT: readonly string[] = [
  "AuditLog",
  "Notification",
  "NotificationDelivery",
  "OutboundMessage",
  "ScheduledDemoMessage",
  "SmsBatch",
  "SmsMessage",
];
/**
 * Other columns that a rule may empty or give their standard value, each added here by name in a
 * reviewed change. None yet: anything outside messages and logs stops the import and goes to the owner.
 */
const REVIEWED: readonly string[] = [];
/** Its standard value would bring cancelled bills back as live ones. */
const NEVER_DEFAULTED: readonly string[] = ["UtilityBill.isVoided"];

export class Rules {
  readonly #rules = new Map<string, Rule>();

  constructor(
    readonly list: readonly Rule[] = [],
    plans?: ReadonlyMap<string, RowPlan>,
  ) {
    for (const [i, rule] of list.entries()) {
      const bad = (why: string) => new CannotStart(`rule ${i + 1} cannot be used: ${why}`);
      for (const key of [
        "model",
        "column",
        "reason",
        "action",
        "why",
        "decidedBy",
        "date",
      ] as const)
        if (typeof rule?.[key] !== "string" || !rule[key].trim()) throw bad(`${key} is missing`);
      if (!/^\d{4}-\d\d-\d\d$/.test(rule.date)) throw bad("date is not like 2026-12-31");
      const column = plans?.get(rule.model)?.columns.find((c) => c.name === rule.column);
      if (plans && !column) throw bad("it names no column that is imported");
      const key = `${rule.model}.${rule.column} ${rule.reason}`;
      if (this.#rules.has(key)) throw bad("another rule covers the same column and reason");
      if (rule.action === "set-empty") {
        if (rule.reason !== "missing-parent") throw bad("set-empty is for missing-parent only");
        if (column && (!column.isOptional || !column.link))
          throw bad("set-empty needs an optional link");
      } else if (rule.action === "take-default") {
        if (rule.reason !== "required-missing")
          throw bad("take-default is for required-missing only");
        if (NEVER_DEFAULTED.includes(`${rule.model}.${rule.column}`))
          throw bad("this column never takes its standard value");
        if (column && column.standard === undefined) throw bad("the column has no standard value");
      } else if (rule.action === "leave-out") {
        if (!MAY_BE_LEFT_OUT.includes(rule.model))
          throw bad("only messages and logs may be left out");
      } else throw bad("action is not known");
      if (!MAY_BE_LEFT_OUT.includes(rule.model) && !REVIEWED.includes(`${rule.model}.${rule.column}`))
        throw bad("a rule changes only messages, logs and the columns reviewed by name");
      this.#rules.set(key, rule);
    }
  }

  action(model: string, column: string, reason: Reason): Action | undefined {
    return this.#rules.get(`${model}.${column} ${reason}`)?.action;
  }
}

export function readRules(file: string | undefined, plans: ReadonlyMap<string, RowPlan>): Rules {
  if (!file) return new Rules();
  let list: unknown;
  try {
    list = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw new CannotStart("the rules file could not be read as JSON");
  }
  if (!Array.isArray(list)) throw new CannotStart("the rules file is not a list");
  return new Rules(list as Rule[], plans);
}
