/**
 * `npm run demo:reset`: start the demo's local database if it is not running, wipe it, recreate the
 * collections and indexes, and seed all three lines through the Module services
 * (scripts/demo/seed-three-lines.ts). Safe to run again at any time: it always starts from empty.
 *
 * Refuses anything but the demo's own 127.0.0.1 database (the same guard the demo-company seed uses).
 */
import fs from "fs";
import { applyDemoEnv, DEMO_DIR, DEMO_MONGO_PORT, DEMO_REFS_FILE, DEMO_UPLOADS_DIR, demoDatabaseUrl } from "./env";

applyDemoEnv("seed");

const log = (m: string) => console.log(m);

async function main() {
  const t0 = Date.now();
  const url = demoDatabaseUrl();
  const { decideDemoSeedRun } = await import("../../src/prisma/demo-seed-guard");
  const decision = decideDemoSeedRun({ databaseUrl: url, productionUrl: undefined, confirmed: true, allowRemote: false });
  if (!decision.ok) throw new Error(`refused: ${decision.reason}`);

  fs.mkdirSync(DEMO_DIR, { recursive: true });
  const { stopWeb, stopApi } = await import("./web");
  if (stopApi()) console.log("Sukaan demo: the running API was stopped (it would be pointing at a wiped database)");
  if (stopWeb()) console.log("Sukaan demo: the web app was stopped (its logins would not survive the wipe)");
  console.log("Sukaan demo: reset");
  console.log(`  local database 127.0.0.1:${DEMO_MONGO_PORT}, files under ${DEMO_DIR}`);
  const { dropDatabase, ensureReplicaSet, pushSchema } = await import("../golden-master/local-mongo");
  await ensureReplicaSet(log);
  // Whatever answered on the port must be the demo's own server, serving the demo's own folder.
  const { assertDemoMongod } = await import("./mongo-check");
  await assertDemoMongod(log);
  console.log("  wiping the demo database and recreating its collections and indexes");
  await dropDatabase(url);
  pushSchema(url);
  fs.rmSync(DEMO_UPLOADS_DIR, { recursive: true, force: true });
  fs.rmSync(DEMO_REFS_FILE, { force: true });

  const prisma = (await import("../../src/lib/prisma")).default;
  const { seedThreeLines } = await import("./seed-three-lines");
  try {
    console.log("");
    const { refs, lines } = await seedThreeLines({ client: prisma as never, log });
    fs.writeFileSync(DEMO_REFS_FILE, JSON.stringify(refs, null, 2) + "\n", "utf8");
    console.log("");
    console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(0)}s. What exists now:`);
    for (const l of lines) console.log(`  - ${l}`);
    console.log("");
    console.log(`Logins (password for every one of them: ${refs.logins.password})`);
    console.log(`  Company admin:        ${refs.logins.admin}`);
    console.log(`  Second company admin: ${refs.logins.secondAdmin}  (never touched a deal, so may clear or uphold a hold)`);
    console.log(`  Platform staff:       ${refs.logins.platform}  (sees and changes the Company's Entitlements)`);
    console.log("");
    console.log("  A property owner:     abdirahman.owner@hamarhomes.test  (also fadumo.owner@, mohamed.owner@, khadija.owner@, abdikarim.owner@, nimco.owner@ hamarhomes.test)");
    console.log("  A tenant:             hodan.tenant@hamarhomes.test  (also yusuf.tenant@, asha.tenant@ hamarhomes.test)");
    console.log("  A building manager:   hassan.manager@hamarhomes.test");
    console.log(`  For the association statement screen: association id ${refs.association.id}, owner id ${refs.association.payingOwnerPersonId} (${refs.association.payingOwnerName}); they are also saved in ${DEMO_REFS_FILE}`);
    console.log("Next: `npm run demo:start` in one window (API and web app, http://localhost:3000), then `npm run demo:walkthrough` in another.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("\nDemo reset failed:", err);
  process.exit(1);
});
