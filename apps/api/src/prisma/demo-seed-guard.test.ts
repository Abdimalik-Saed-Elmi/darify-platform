import { describe, expect, it } from "vitest";
import { decideDemoSeedRun, mongoHosts } from "./demo-seed-guard";

const production = "mongodb+srv://app:secret@cluster0.abc12.mongodb.net/skyproperty?retryWrites=true";
const local = "mongodb://localhost:27017/skyproperty_demo?replicaSet=rs0";

describe("demo seed guard", () => {
  it("reads the hosts of a connection string", () => {
    expect(mongoHosts(production)).toEqual(["cluster0.abc12.mongodb.net"]);
    expect(mongoHosts(local)).toEqual(["localhost"]);
    expect(mongoHosts("mongodb://u:p@127.0.0.1:27017,localhost:27018/db")).toEqual(["127.0.0.1", "localhost"]);
    expect(mongoHosts(undefined)).toEqual([]);
  });

  it("runs only with --confirm-demo on a local database", () => {
    expect(decideDemoSeedRun({ databaseUrl: local, productionUrl: production, confirmed: true, allowRemote: false })).toMatchObject({ ok: true, isProduction: false });
    expect(decideDemoSeedRun({ databaseUrl: local, productionUrl: production, confirmed: false, allowRemote: false })).toMatchObject({ ok: false, reason: expect.stringMatching(/--confirm-demo/) });
    expect(decideDemoSeedRun({ databaseUrl: undefined, productionUrl: production, confirmed: true, allowRemote: false })).toMatchObject({ ok: false });
  });

  it("refuses the production host from .env, and any remote host, without --allow-remote", () => {
    expect(decideDemoSeedRun({ databaseUrl: production, productionUrl: production, confirmed: true, allowRemote: false })).toMatchObject({ ok: false, reason: expect.stringMatching(/production host/) });
    const other = "mongodb+srv://u:p@test-cluster.xyz.mongodb.net/demo";
    expect(decideDemoSeedRun({ databaseUrl: other, productionUrl: production, confirmed: true, allowRemote: false })).toMatchObject({ ok: false, reason: expect.stringMatching(/not a local/) });
    expect(decideDemoSeedRun({ databaseUrl: other, productionUrl: production, confirmed: true, allowRemote: true })).toMatchObject({ ok: true, isProduction: false });
    // Even with --allow-remote the confirmation is still needed.
    expect(decideDemoSeedRun({ databaseUrl: other, productionUrl: production, confirmed: false, allowRemote: true })).toMatchObject({ ok: false });
  });
});
