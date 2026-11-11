/** `npm run demo:stop`: stop the API and the web app and shut the demo's local database down. The data stays on disk for the next start. */
import { applyDemoEnv, DEMO_MONGO_PORT } from "./env";

applyDemoEnv("seed");

(async () => {
  const { stopWeb, stopApi } = await import("./web");
  console.log(stopApi() ? "Sukaan demo: the API was stopped." : "Sukaan demo: the API was not running.");
  console.log(stopWeb() ? "Sukaan demo: the web app was stopped." : "Sukaan demo: the web app was not running.");
  const { shutdown } = await import("../golden-master/local-mongo");
  const stopped = await shutdown();
  console.log(stopped ? `Sukaan demo: the local database on 127.0.0.1:${DEMO_MONGO_PORT} was stopped.` : "Sukaan demo: the local database was not running.");
})().catch((err) => {
  console.error("Demo stop failed:", err);
  process.exit(1);
});
