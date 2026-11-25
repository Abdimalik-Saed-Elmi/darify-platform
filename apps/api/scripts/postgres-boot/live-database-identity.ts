/*
 * WHICH DATABASE DID THIS CLIENT ACTUALLY READ? — asked of the connection, never of a variable.
 *
 * M1a's done-when is "the route answers from Postgres AND THE LOG PROVES WHICH DATABASE IT READ".
 * A line that prints "postgres" because SUKAAN_DB said so proves nothing: it would print the same
 * word with the Mongo client in the process and a typo in the datasource. So this probe reads the
 * identity BACK OUT of the live connection, and it does not look at the environment at all:
 *
 *   - it sends `SELECT version(), current_database(), inet_server_port()`. Only a PostgreSQL
 *     connection answers that, and the server's own version string comes back in the answer;
 *   - if that errors, it sends `{ buildInfo: 1 }` as a raw command. Only a MongoDB connection
 *     answers that, and mongod's own version string comes back in the answer.
 *
 * Whichever answered IS the provider, and the evidence quoted in the log is the server's words.
 * Neither call can succeed against the other engine, so the answer cannot be faked by configuration.
 */

export type LiveDatabaseIdentity = {
  /** Derived from WHICH probe answered, never from an environment variable. */
  provider: "postgresql" | "mongodb";
  /** The server's own version string, as the server said it. */
  serverVersion: string;
  /** The database the connection is actually in. */
  database: string;
  /** Postgres: the port the server reports. Mongo: the host:port mongod reports, when it gives one. */
  endpoint: string;
  /** The exact probe that produced this, so the log quotes its own evidence. */
  probe: string;
};

type AnyClient = {
  $queryRawUnsafe: (sql: string) => Promise<unknown>;
  $runCommandRaw?: (cmd: Record<string, unknown>) => Promise<unknown>;
};

export class DatabaseIdentityUnknown extends Error {
  constructor(readonly postgresError: string, readonly mongoError: string) {
    super(
      "neither probe answered, so WHICH database this client reads is not known: " +
        `postgres probe said [${postgresError}]; mongo probe said [${mongoError}]`,
    );
  }
}

const POSTGRES_PROBE =
  "SELECT version() AS server_version, current_database() AS database, inet_server_port() AS port";

export async function readLiveDatabaseIdentity(client: AnyClient): Promise<LiveDatabaseIdentity> {
  let postgresError = "not attempted";
  try {
    const rows = (await client.$queryRawUnsafe(POSTGRES_PROBE)) as Array<{
      server_version: string;
      database: string;
      port: number | bigint;
    }>;
    const row = rows[0];
    if (!row || !row.server_version) throw new Error("the probe answered with no version row");
    return {
      provider: "postgresql",
      serverVersion: row.server_version,
      database: row.database,
      endpoint: `port ${String(row.port)}`,
      probe: POSTGRES_PROBE,
    };
  } catch (e) {
    postgresError = (e as Error).message.split("\n").filter(Boolean).slice(-1)[0] ?? String(e);
  }

  let mongoError = "the client has no $runCommandRaw, so it is not a MongoDB client";
  if (typeof client.$runCommandRaw === "function") {
    try {
      const info = (await client.$runCommandRaw({ buildInfo: 1 })) as { version?: string };
      const stats = (await client.$runCommandRaw({ dbStats: 1 })) as { db?: string };
      const host = (await client.$runCommandRaw({ hello: 1 })) as { me?: string };
      if (!info || !info.version) throw new Error("buildInfo answered with no version");
      return {
        provider: "mongodb",
        serverVersion: `MongoDB ${info.version}`,
        database: stats?.db ?? "(dbStats gave no name)",
        endpoint: host?.me ?? "(hello gave no host)",
        probe: "$runCommandRaw({ buildInfo: 1 }) + { dbStats: 1 } + { hello: 1 }",
      };
    } catch (e) {
      mongoError = (e as Error).message.split("\n").filter(Boolean).slice(-1)[0] ?? String(e);
    }
  }

  throw new DatabaseIdentityUnknown(postgresError, mongoError);
}

/** One line, quoting the server's own words and the probe that got them. */
export function identityLine(id: LiveDatabaseIdentity, prefix = "live database"): string {
  return (
    `${prefix}: provider=${id.provider} database=${id.database} ${id.endpoint} ` +
    `server=${JSON.stringify(id.serverVersion)} read back by \`${id.probe}\``
  );
}
