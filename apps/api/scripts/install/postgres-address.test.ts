/** WHICH DATABASE ADDRESSES NEED THE DATABASE'S CERTIFICATE (scripts/install/postgres.js), and what pg_dump is given. */
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";

const { databaseUrl, libpqEnv } = createRequire(__filename)("./postgres.js") as {
  databaseUrl: () => URL;
  libpqEnv: (url: URL) => Record<string, string | undefined>;
};

const CHECKED = "sslmode=require&sslcert=/etc/example/database.crt&sslaccept=strict";
const at = (rest: string) => {
  vi.stubEnv("DATABASE_URL_POSTGRES", `postgresql://someone:invented@${rest}`);
  return databaseUrl();
};

describe("the database's address", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(["127.0.0.1:5432/x", "localhost/x", "[::1]:5432/x", "localhost/x?host=/var/run/postgresql", "db.example.test/x?host=localhost"])(
    "on this machine, needs no certificate: %s",
    (rest) => expect(() => at(rest)).not.toThrow(),
  );

  it.each(["db.example.test/x", "localhost/x?host=db.example.test", "db.example.test/x?host=10.0.0.9", "localhost/x?host=localhost&host=db.example.test"])(
    "on another machine, is refused without its certificate and taken with it: %s",
    (rest) => {
      expect(() => at(rest)).toThrow(/points at another machine/);
      const more = rest.includes("?") ? "&" : "?";
      expect(() => at(`${rest}${more}sslmode=require`)).toThrow(/points at another machine/);
      expect(() => at(`${rest}${more}${CHECKED}`)).not.toThrow();
    },
  );

  it("pg_dump goes to the same machine as the API's client, and checks the same certificate", () => {
    expect(libpqEnv(at(`localhost/x?host=db.example.test&${CHECKED}`))).toMatchObject({
      PGHOST: "db.example.test",
      PGSSLMODE: "verify-full",
      PGSSLROOTCERT: "/etc/example/database.crt",
    });
    expect(libpqEnv(at("localhost/x?host=/var/run/postgresql")).PGHOST).toBe("/var/run/postgresql");
    expect(libpqEnv(at("[::1]:5433/x"))).toMatchObject({ PGHOST: "::1", PGPORT: "5433" });
  });
});
