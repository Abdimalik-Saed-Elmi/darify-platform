import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import type { PersonKind, PersonRow, PossibleDuplicate, RecordedIdentity } from "../domain/person";
import type { PersonDirectory } from "../application/record-person";
import type { PersonReader } from "../application/read-persons";
import { insertRecordedPerson, queryLikelyDuplicates, queryPersons, queryPickablePerson } from "./person-directory.queries";

/**
 * The Person rows, through the process's ONE Prisma client (src/lib/prisma.ts): on PostgreSQL it carries the
 * translation shim and the ADR-018 omit, so a row read here is the row the Express handler returned. Each method
 * runs the query person-directory.service.ts ran for the Express handler - the same function, not a copy
 * (person-directory.queries.ts). Infrastructure is the only layer that reaches a Prisma delegate (layer-rule.ts).
 */
type Db = Parameters<typeof queryPersons>[0];
const db = (): Db => prisma as unknown as Db;

@Injectable()
export class PrismaPersonRepository implements PersonDirectory, PersonReader {
  insert(input: { companyId: string; kind: PersonKind; details: Partial<Record<keyof RecordedIdentity, string>> }): Promise<string> {
    return insertRecordedPerson(db(), input);
  }

  findPickable(companyId: string, personId: string): Promise<PersonRow | null> {
    return queryPickablePerson(db(), companyId, personId);
  }

  likelyDuplicates(companyId: string, identity: RecordedIdentity, exceptId: string): Promise<PossibleDuplicate[]> {
    return queryLikelyDuplicates(db(), companyId, identity, exceptId);
  }

  search(query: { companyId: string; q: string; kind?: PersonKind | null; take: number }): Promise<PersonRow[]> {
    return queryPersons(db(), query);
  }
}
