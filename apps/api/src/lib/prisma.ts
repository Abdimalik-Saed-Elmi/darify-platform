import { PrismaClient } from '@prisma/client';
import logger from './logger';

declare global {
  var __prisma: PrismaClient | undefined;
}

const prisma =
  globalThis.__prisma ||
  new PrismaClient({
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
  });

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
