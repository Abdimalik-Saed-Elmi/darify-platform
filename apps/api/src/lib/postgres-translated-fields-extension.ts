/*
 * The Prisma query extension that applies lib/postgres-translated-fields.ts to every model
 * operation of the PostgreSQL client (ticket 53). Loaded by lib/prisma.ts on its PostgreSQL arm
 * only. A query extension also runs inside interactive transactions (`prisma.$transaction(async
 * (tx) => ...)`), so a write in a transaction is translated the same way as one outside it.
 */
import type { PrismaClient } from '@prisma/client';
import { buildTranslator, type DmmfModel } from './postgres-translated-fields';

export function withTranslatedFields(
  client: PrismaClient,
  models: readonly DmmfModel[],
  mongoModels: readonly DmmfModel[],
): unknown {
  const t = buildTranslator(models, mongoModels);
  return client.$extends({
    name: 'postgres-translated-fields',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const result = await query(t.args(model, operation, args) as typeof args);
          return t.result(model, operation, result);
        },
      },
    },
  });
}
