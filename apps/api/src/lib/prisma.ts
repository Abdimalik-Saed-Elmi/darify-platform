import "../utils/process-zone"; // the process zone never decides a day (Brief 15 A)
import { PrismaClient } from '@prisma/client';
import logger from './logger';
import { sharedPrismaClientOptions } from './prisma-client-options';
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
const PostgresClient = usePostgres
  ? (require(require('path').join(__dirname, '..', '..', 'node_modules', '.prisma', 'client-postgres'))
      .PrismaClient as typeof PrismaClient)
  : null;
const ClientCtor: typeof PrismaClient = PostgresClient ?? PrismaClient;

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
 * with no cast over the options object to hide a mistake in either branch.)
 */
const prisma =
  globalThis.__prisma ||
  ((usePostgres
    ? new ClientCtor({
        ...sharedPrismaClientOptions,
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
 * extension: `usePostgres` false short-circuits before either module is loaded.
 */
const exported: PrismaClient = usePostgres
  ? (require('./postgres-translated-fields-extension').withTranslatedFields(
      prisma,
      require(require('path').join(__dirname, '..', '..', 'node_modules', '.prisma', 'client-postgres')).Prisma.dmmf
        .datamodel.models,
      require('@prisma/client').Prisma.dmmf.datamodel.models,
    ) as PrismaClient)
  : prisma;

export default exported;
