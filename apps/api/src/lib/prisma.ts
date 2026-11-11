import "../utils/process-zone"; // the process zone never decides a day (Brief 15 A)
import { PrismaClient } from '@prisma/client';
import logger from './logger';
import { sharedPrismaClientOptions } from './prisma-client-options';

declare global {
  var __prisma: PrismaClient | undefined;
}

const prisma =
  globalThis.__prisma ||
  (new PrismaClient({
    ...sharedPrismaClientOptions,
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
