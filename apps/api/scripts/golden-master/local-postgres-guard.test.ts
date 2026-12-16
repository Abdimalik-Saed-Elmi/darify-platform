import { describe, expect, it } from "vitest";
import { assertHarnessPostgresUrl, GM_PG_DB_NAME, GM_PG_PORT, harnessPostgresUrl } from "./local-postgres";

/**
 * #159 / #195 review: the PostgreSQL arm drops and recreates its database, so the guard must refuse
 * every URL that is not exactly the harness's own database on this machine.
 */
const base = `postgresql://sukaan:sukaan@localhost:${GM_PG_PORT}/${GM_PG_DB_NAME}`;

describe("#159: the golden-master PostgreSQL URL guard", () => {
  it("accepts the harness's own URL, and the 127.0.0.1 and postgres:// spellings", () => {
    expect(() => assertHarnessPostgresUrl(harnessPostgresUrl())).not.toThrow();
    expect(() => assertHarnessPostgresUrl(base.replace("localhost", "127.0.0.1"))).not.toThrow();
    expect(() => assertHarnessPostgresUrl(base.replace("postgresql://", "postgres://"))).not.toThrow();
  });

  it.each([
    ["a query string (Prisma's ?host= overrides the authority)", `${base}?host=db.example.test`],
    ["any other query parameter", `${base}?schema=public`],
    ["a fragment", `${base}#x`],
    ["a wrong host", base.replace("localhost", "db.example.test")],
    ["a wrong port", base.replace(`:${GM_PG_PORT}/`, `:${GM_PG_PORT + 1}/`)],
    ["a wrong user", base.replace("sukaan:sukaan@", "postgres:sukaan@")],
    ["a wrong database name", base.replace(GM_PG_DB_NAME, "sukaan")],
    ["another protocol", base.replace("postgresql://", "mysql://")],
  ])("refuses %s", (_what, url) => {
    expect(() => assertHarnessPostgresUrl(url)).toThrow(/Refusing/);
  });

  it("refuses an unset URL", () => {
    expect(() => assertHarnessPostgresUrl(undefined)).toThrow(/not set/);
  });
});
