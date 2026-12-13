import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import type { UnitTypeAuditTrail, UnitTypeRepository, UnitTypeTransactions } from "../application/unit-type-ports";
import { UnitTypeAuditRows } from "./audit-log.unit-type-audit-trail";
import { UnitTypeRows } from "./prisma-unit-type.repository";

/**
 * ONE DATABASE TRANSACTION PER UNIT-TYPE WRITE (#146 items 4 and 5, ruled 7 Dec; RUN.md backlog row 16).
 *
 * `run` opens an interactive transaction on the process's ONE Prisma client (src/lib/prisma.ts - on PostgreSQL its
 * transaction client carries the same translation shim and ADR-018 omit) and hands the work the repository and the
 * audit trail bound to that transaction's client. The row and its audit row commit together or not at all: a
 * failing audit write rolls the row back, so no Management Charge rate changes without its audit row.
 *
 * The shape is the building repository's (`register`: prisma.$transaction with the work inside). Infrastructure is
 * the only layer that reaches a Prisma delegate (layer-rule.ts); the services see only the ports.
 */
@Injectable()
export class PrismaUnitTypeTransactions implements UnitTypeTransactions {
  run<T>(work: (tx: { unitTypes: UnitTypeRepository; audit: UnitTypeAuditTrail }) => Promise<T>): Promise<T> {
    return prisma.$transaction(async (tx) => work({ unitTypes: new UnitTypeRows(tx), audit: new UnitTypeAuditRows(tx) }));
  }
}
