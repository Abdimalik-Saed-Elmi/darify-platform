import type { PrismaClient } from "@prisma/client";
import { usePostgres } from "./db-provider";
import logger from "./logger";

/**
 * WHY A POSTGRESQL SERVER COULD NOT START ON ITS DATABASE, in words that repeat no setting.
 *
 * Prisma's own message names the host, the user and the database, so only its code is read here. A code
 * that is not listed is named as it is, which is enough to look it up and gives nothing away.
 */
const REASONS: Record<string, string> = {
  P1000: "PostgreSQL refused the user name or the password in DATABASE_URL_POSTGRES",
  P1001: "PostgreSQL cannot be reached at the address in DATABASE_URL_POSTGRES",
  P1002: "PostgreSQL was reached at the address in DATABASE_URL_POSTGRES but did not answer in time",
  P1003: "the database named in DATABASE_URL_POSTGRES does not exist",
  P1010: "the user in DATABASE_URL_POSTGRES may not use that database",
  P1013: "DATABASE_URL_POSTGRES is not a valid address",
  "42P01": "the database has no tables yet: run the database step (node scripts/install/migrate.js) first",
};

export function databaseStartFailure(error: unknown): string {
  const e = (error ?? {}) as { errorCode?: string; code?: string; meta?: { code?: string } };
  const code = e.meta?.code ?? e.errorCode ?? e.code ?? "no code"; // PostgreSQL's own code, then Prisma's
  return `${REASONS[code] ?? "the database could not be opened"} (${code})`;
}

type Sql = { $queryRawUnsafe: (query: string) => Promise<unknown> };
type Ping = { $runCommandRaw: (command: Record<string, unknown>) => Promise<unknown> };

/** True when the database answers one query within `withinMs`. For GET /health/ready; never throws, never waits longer. */
export async function databaseAnswers(client: PrismaClient, withinMs = 2_000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), withinMs);
  });
  try {
    const asked = (usePostgres ? (client as unknown as Sql).$queryRawUnsafe("SELECT 1") : (client as unknown as Ping).$runCommandRaw({ ping: 1 })).then(
      () => true as const,
    );
    return await Promise.race([asked, late]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Connect, and on PostgreSQL read one table, so a server never starts on a database that was not prepared. */
export async function connectDatabase(client: PrismaClient): Promise<void> {
  if (!usePostgres) return client.$connect();
  try {
    await client.$connect();
    // As SQL, because the kernel reads no area's model: this asks whether the table is there, not what it holds.
    await (client as unknown as Sql).$queryRawUnsafe('SELECT 1 FROM "user" LIMIT 1');
  } catch (error) {
    logger.error(`The server did not start: ${databaseStartFailure(error)}`);
    process.exit(1);
  }
}
