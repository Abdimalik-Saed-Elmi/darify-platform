import { PrismaClient } from '@prisma/client';
import logger from './logger';
import { FROZEN_RESPONSE_OMIT } from './frozen-responses';

declare global {
  var __prisma: PrismaClient | undefined;
}

const prisma =
  globalThis.__prisma ||
  (new PrismaClient({
    // ADR-018 compatibility shim: Phase 0 fields stay out of existing responses.
    omit: FROZEN_RESPONSE_OMIT,
    // Atlas round-trips are slow; the 5s default expires multi-step transactions.
    transactionOptions: { maxWait: 10_000, timeout: 20_000 },
    log:
      process.env.NODE_ENV === 'development'
        ? [
            { emit: 'event', level: 'query' },
            { emit: 'event', level: 'error' },
            { emit: 'event', level: 'warn' },
          ]
        : [{ emit: 'event', level: 'error' }],
  }) as unknown as PrismaClient);

// Logging
if (process.env.NODE_ENV === 'development') {
  prisma.$on('query' as never, (e: any) => logger.formatPrismaQuery(e));
  prisma.$on('error' as never, (e: any) => logger.error('Prisma Error:', e.message));
  prisma.$on('warn' as never, (e: any) => logger.warn('Prisma Warning:', e.message));
}

if (process.env.NODE_ENV !== 'production') {
  globalThis.__prisma = prisma;
}

export default prisma;
