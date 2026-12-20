/*
 * Data import, step 5: the PostgreSQL side of the verification. It only reads: the connection itself is
 * opened read-only, and so is every transaction on it.
 */
import path from "path";
import { CannotStart } from "../counts/read-only";

const API = path.join(__dirname, "..", "..", "..");
const LONGEST_MS = 6 * 60 * 60 * 1000;
const ROWS_AT_ONCE = 2000;

export type Ask = <T>(sql: string) => Promise<T[]>;
export type Rows = <T>(sql: string) => AsyncGenerator<T>;
interface Sql {
  $executeRawUnsafe(sql: string): Promise<number>;
  $queryRawUnsafe<T>(sql: string): Promise<T>;
}
interface Client extends Sql {
  $transaction<T>(
    work: (tx: Sql) => Promise<T>,
    options: { timeout: number; maxWait: number },
  ): Promise<T>;
  $disconnect(): Promise<void>;
}

/** The address without any option of its own, when it names this database on this computer. */
export function localTarget(url: string | undefined, name: string | undefined): string {
  if (!url) throw new CannotStart("IMPORT_TARGET_POSTGRES_URL is not set");
  if (!name) throw new CannotStart("name the target database with --target=NAME");
  let given: URL;
  try {
    given = new URL(url);
  } catch {
    throw new CannotStart("the target address is not a valid address");
  }
  if (!/^postgres(ql)?:$/.test(given.protocol))
    throw new CannotStart("the target address is not a PostgreSQL address");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(given.hostname))
    throw new CannotStart("the target must be on this computer");
  if (decodeURIComponent(given.pathname.slice(1)) !== name)
    throw new CannotStart("--target is not the database that the target address names");
  // An option could name another server or schema.
  given.search = "";
  return given.href;
}

export class ReadOnlyTarget {
  private constructor(private readonly client: Client) {}

  static async open(localUrl: string): Promise<ReadOnlyTarget> {
    const url = new URL(localUrl);
    url.searchParams.set("connection_limit", "1");
    url.searchParams.set("options", "-c default_transaction_read_only=on");
    let made: { PrismaClient: new (options: object) => Client };
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      made = require(path.join(API, "node_modules", ".prisma", "client-postgres"));
    } catch {
      throw new CannotStart("the PostgreSQL client is not there; generate it first");
    }
    const target = new ReadOnlyTarget(
      new made.PrismaClient({ datasources: { db: { url: url.href } }, log: [] }),
    );
    try {
      const [{ on }] = await target.view((ask) =>
        ask<{ on: string }>(`SELECT current_setting('default_transaction_read_only') AS on`),
      );
      if (on !== "on") throw new CannotStart("the target connection is not read-only");
    } catch (error) {
      await target.close();
      if (error instanceof CannotStart) throw error;
      throw new CannotStart("the target database could not be reached");
    }
    return target;
  }
  close = () => this.client.$disconnect();

  /** Everything `work` asks is answered from one moment, and nothing in it can write. */
  view<T>(work: (ask: Ask, rows: Rows) => Promise<T>): Promise<T> {
    return this.client.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
        // A double is written with every digit it needs, whatever the server is set to.
        await tx.$executeRawUnsafe(`SET LOCAL extra_float_digits = 1`);
        await tx.$executeRawUnsafe(`SET LOCAL jit = off`);
        return work(
          (sql) => tx.$queryRawUnsafe(sql),
          (sql) => pages(tx, sql),
        );
      },
      { timeout: LONGEST_MS, maxWait: 60_000 },
    );
  }
}

/** The rows of a query, a page at a time. */
async function* pages<T>(tx: Sql, sql: string): AsyncGenerator<T> {
  await tx.$executeRawUnsafe(`DECLARE verify_rows NO SCROLL CURSOR FOR ${sql}`);
  for (;;) {
    const page = await tx.$queryRawUnsafe<T[]>(`FETCH ${ROWS_AT_ONCE} FROM verify_rows`);
    yield* page;
    if (page.length < ROWS_AT_ONCE) break;
  }
  await tx.$executeRawUnsafe(`CLOSE verify_rows`);
}
