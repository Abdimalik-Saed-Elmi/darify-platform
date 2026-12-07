import { Module, type DynamicModule } from "@nestjs/common";
import {
  PERSON_AUDIT_TRAIL,
  PERSON_COMPANY_WRITABILITY,
  PERSON_DIRECTORY,
  RECORD_PERSON,
  RecordPerson,
  type PersonAuditTrail,
  type PersonCompanyWritability,
  type PersonDirectory,
} from "./application/record-person";
import { GET_PERSON, GetPerson, PERSON_READER, SEARCH_PERSONS, SearchPersons, type PersonReader } from "./application/read-persons";
import { AuditLogPersonTrail } from "./infrastructure/audit-log.person-audit-trail";
import { PrismaPersonRepository } from "./infrastructure/prisma-person.repository";
import { PersonController } from "./presentation/person.controller";

/**
 * THE PERSON MODULE (core, issue #106): the Company's Persons - GET /persons, POST /persons and GET
 * /persons/:personId on the admin mount. The shape of the facility module (#103, #104): it wires its own layers -
 * the controller (presentation) gets the application services by token, never an infrastructure class; the
 * services get their ports bound here to the infrastructure that implements them.
 *
 * One port is NOT core's to implement: whether a Company may write is platform's answer, and core reads only
 * kernel (src/architecture/areas.ts). The composition root passes it in (register's argument).
 *
 * The module registers the routes and nothing in front of them: the guard chain is the composition root's,
 * exactly as the Express router file (src/routes/admin/index.ts) - not the controller - owned it.
 */
@Module({})
export class PersonModule {
  static register(ports: { companyWritability: PersonCompanyWritability }): DynamicModule {
    return {
      module: PersonModule,
      controllers: [PersonController],
      providers: [
        PrismaPersonRepository,
        AuditLogPersonTrail,
        // One repository, bound to each port that the services name.
        { provide: PERSON_DIRECTORY, useExisting: PrismaPersonRepository },
        { provide: PERSON_READER, useExisting: PrismaPersonRepository },
        { provide: PERSON_AUDIT_TRAIL, useExisting: AuditLogPersonTrail },
        { provide: PERSON_COMPANY_WRITABILITY, useValue: ports.companyWritability },
        {
          provide: RECORD_PERSON,
          useFactory: (d: PersonDirectory, a: PersonAuditTrail, w: PersonCompanyWritability) => new RecordPerson(d, a, w),
          inject: [PERSON_DIRECTORY, PERSON_AUDIT_TRAIL, PERSON_COMPANY_WRITABILITY],
        },
        { provide: SEARCH_PERSONS, useFactory: (r: PersonReader) => new SearchPersons(r), inject: [PERSON_READER] },
        { provide: GET_PERSON, useFactory: (r: PersonReader) => new GetPerson(r), inject: [PERSON_READER] },
      ],
    };
  }
}
