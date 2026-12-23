import { Inject, Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import { UNIT_PM_FACTS, type UnitAuditTrail, type UnitPmFacts, type UnitRepository, type UnitTransactions } from "../application/unit-ports";
import { UnitAuditRows } from "./audit-log.unit-audit-trail";
import { UnitRows, type UnitDb } from "./prisma-unit.repository";

/**
 * ONE DATABASE TRANSACTION PER UNIT WRITE (#155; RUN.md backlog row 16 extended to the Unit, and the race the #167
 * review found). The shape is the unit type's (src/business/core/unit-type/infrastructure/prisma-unit-type-transactions.ts,
 * #146): `run` opens an interactive transaction on the process's ONE Prisma client (src/lib/prisma.ts - on PostgreSQL
 * its transaction client carries the same translation shim and ADR-018 omit) and hands the work the repository and
 * the audit trail bound to that transaction's client. What the work writes commits together or not at all.
 *
 * Infrastructure is the only layer that reaches a Prisma delegate (layer-rule.ts); the services see only the ports.
 */
@Injectable()
export class PrismaUnitTransactions implements UnitTransactions {
  constructor(@Inject(UNIT_PM_FACTS) private readonly pm: UnitPmFacts) {}

  run<T>(work: (tx: { units: UnitRepository; audit: UnitAuditTrail }) => Promise<T>): Promise<T> {
    return prisma.$transaction(async (tx) => work({ units: new UnitRows(tx as unknown as UnitDb, this.pm), audit: new UnitAuditRows(tx) }));
  }
}
