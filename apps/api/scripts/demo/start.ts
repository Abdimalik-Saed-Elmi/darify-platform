/**
 * `npm run demo:start`: start the demo's local database if it is not running, check the demo has
 * been seeded, and start the API on the demo port with the demo's environment. Stop it with Ctrl+C.
 * The database keeps running in the background; `npm run demo:stop` shuts it down.
 */
import { applyDemoEnv, DEMO_API_PORT, DEMO_MONGO_PORT, demoDatabaseUrl } from "./env";

applyDemoEnv("serve");

async function main() {
  const { ensureReplicaSet } = await import("../golden-master/local-mongo");
  console.log(`Sukaan demo: starting the local database on 127.0.0.1:${DEMO_MONGO_PORT} if needed`);
  await ensureReplicaSet((m) => console.log(m));
  const { assertDemoMongod } = await import("./mongo-check");
  await assertDemoMongod((m) => console.log(m));
  const { MongoClient } = await import("mongodb");
  const mc = new MongoClient(demoDatabaseUrl(), { serverSelectionTimeoutMS: 5000 });
  let companies = 0;
  try {
    await mc.connect();
    companies = await mc.db().collection("Company").countDocuments();
  } finally {
    await mc.close();
  }
  if (!companies) {
    console.error("\nThe demo database is empty. Run `npm run demo:reset` first, then start again.");
    process.exit(2);
  }
  const { startWeb, writeApiPid } = await import("./web");
  writeApiPid();
  startWeb((m) => console.log(m));
  console.log(`Sukaan demo: API on http://localhost:${DEMO_API_PORT} (health: http://localhost:${DEMO_API_PORT}/health). Ctrl+C stops it.\n`);
  await import("../../src/index");
}

main().catch((err) => {
  console.error("\nDemo start failed:", err);
  process.exit(1);
});
