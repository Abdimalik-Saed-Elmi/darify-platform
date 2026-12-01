import "../utils/process-zone"; // the process zone never decides a day (Brief 15 A)
import { PrismaClient, Prisma as MongoPrisma } from '@prisma/client';
import logger from './logger';
import { FROZEN_RESPONSE_OMIT, sharedPrismaClientOptions } from './prisma-client-options';
import { assertShimCoversEveryModel, mergeOmit, translationAddedOmit } from './translation-added-omit';
// Ticket 53: pure (the translator and a type); imported statically, APPLIED only on the PostgreSQL arm below.
import { withTranslatedFields } from './postgres-translated-fields-extension';
// Read once in lib/db-provider.ts so utils/mongo-filters.ts takes the SAME answer as this client.
import { usePostgres } from './db-provider';

/*
 * WHICH CLIENT THIS IS, chosen by one environment variable (M1a, 25 November 2026).
 *
 * SUKAAN_DB unset or 'mongo' -- the DEFAULT and the only thing any existing caller does -- is the
 * generated MongoDB client from prisma/schema.prisma, exactly as before. The nine oracle gates and
 * the 3,361-tests-across-316-files baseline were certified against that client, so this file must
 * not move them: never move the measuring instrument and the thing measured in the same change.
 *
 * SUKAAN_DB=postgres selects the SECOND client, generated from prisma/schema.postgres.prisma into
 * node_modules/.prisma/client-postgres (its own `output`, so it cannot overwrite the first), and
 * reads DATABASE_URL_POSTGRES. prisma/schema.prisma is not edited at all.
 *
 * `require`, not `import`: on the default path the Postgres client is never loaded, so a missing or
 * half-generated second client cannot affect the app or the suite.
 */
const PostgresModule = usePostgres
  ? require(require('path').join(__dirname, '..', '..', 'node_modules', '.prisma', 'client-postgres'))
  : null;
const PostgresClient = PostgresModule ? (PostgresModule.PrismaClient as typeof PrismaClient) : null;
const ClientCtor: typeof PrismaClient = PostgresClient ?? PrismaClient;

/*
 * ADR-018 SHIM, PART 2 (ticket 55) - POSTGRES BRANCH ONLY. The columns the translation added
 * (legacyId on 146 models, companyId ADDED by ADR-054 on 9; the 3 companyId RENAMED from
 * parentCompanyId are not hidden - see RENAMED_NOT_ADDED) are hidden from results, computed from
 * the two clients' own data models (src/lib/translation-added-omit.ts). The default branch below
 * never sees this object, so the MongoDB client's options are exactly what they were. The cast is
 * over the omit value alone: its keys are the POSTGRES client's, which the Mongo-typed constructor
 * cannot name.
 */
export const postgresResponseOmit = PostgresModule
  ? mergeOmit(FROZEN_RESPONSE_OMIT, translationAddedOmit(PostgresModule.Prisma.dmmf.datamodel, MongoPrisma.dmmf.datamodel))
  : null;
// A stale or wrong Postgres client would make the shim a silent no-op: refuse to start instead.
if (PostgresModule && postgresResponseOmit) {
  assertShimCoversEveryModel(postgresResponseOmit, PostgresModule.Prisma.dmmf.datamodel, MongoPrisma.dmmf.datamodel);
}

// Hoisted unchanged from below, so the two construction calls cannot drift apart.
const logOptions =
  process.env.NODE_ENV === 'development'
    ? ([
        { emit: 'event', level: 'query' },
        { emit: 'event', level: 'error' },
        { emit: 'event', level: 'warn' },
      ] as const)
    : ([{ emit: 'event', level: 'error' }] as const);

declare global {
  var __prisma: PrismaClient | undefined;
}

/*
 * TWO CONSTRUCTION CALLS, NOT ONE WITH A SPREAD. The default branch is literally the call that
 * was here before this change - same constructor, same options, no datasourceUrl key at all -
 * because that is the client the oracle was certified against. (A single call with a spread
 * union also does not type-check against Prisma's Subset<> options type; the explicit pair does,
 * with no cast over the options object to hide a mistake in either branch.) ONE EXCEPTION since
 * ticket 55: the postgres branch's `omit` value is cast, because its keys are the Postgres client's
 * and the constructor is typed by the Mongo one. The cast covers that one value, not the object.
 */
const prisma =
  globalThis.__prisma ||
  ((usePostgres
    ? new ClientCtor({
        ...sharedPrismaClientOptions,
        omit: postgresResponseOmit as unknown as typeof FROZEN_RESPONSE_OMIT,
        datasourceUrl: process.env.DATABASE_URL_POSTGRES,
        log: [...logOptions],
      })
    : new PrismaClient({
        ...sharedPrismaClientOptions,
        log: [...logOptions],
      })) as unknown as PrismaClient);

// Logging
if (process.env.NODE_ENV === 'development') {
  prisma.$on('query' as never, (e: any) => logger.formatPrismaQuery(e));
  prisma.$on('error' as never, (e: any) => logger.error('Prisma Error:', e.message));
  prisma.$on('warn' as never, (e: any) => logger.warn('Prisma Warning:', e.message));
}

if (process.env.NODE_ENV !== 'production') {
  globalThis.__prisma = prisma;
}

/*
 * TICKET 53: on PostgreSQL only, the fields the schema translation renamed or turned into join
 * tables (parentCompanyId, User.utilityCompanyIds, UtilityCompany.assignedBuildingIds,
 * PromoCode.companyIds) are translated at this seam, in lib/postgres-translated-fields.ts, so every
 * caller - route, service, job - reads the translated schema without naming it. Both DMMFs are
 * passed: the translator refuses to build if the MongoDB schema has a field PostgreSQL lacks and
 * no translation covers. On MongoDB the export below is the very client built above, with no
 * extension: the module is imported but never called there.
 *
 * ORDER WITH TICKET 55 (merged): the startup guard has already run above, and the omit is applied
 * at construction, so this extension wraps a client that already hides the translation-added
 * columns. The omit never hides the renamed `companyId` (RENAMED_NOT_ADDED, derived from
 * RENAMED_SCALARS), so the translator still finds it on each row and renames it back.
 */
const exported: PrismaClient = PostgresModule
  ? (withTranslatedFields(
      prisma,
      PostgresModule.Prisma.dmmf.datamodel.models,
      MongoPrisma.dmmf.datamodel.models,
    ) as PrismaClient)
  : prisma;

export default exported;
