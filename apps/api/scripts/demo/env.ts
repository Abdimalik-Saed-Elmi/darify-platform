/**
 * The runnable demo (Brief 11 section 9; docs/DEMO.md): one local mongod, one database, one API
 * port and one folder of uploaded files, all under <repo>/.demo. Nothing here reaches the network,
 * no Atlas, no Spaces, no gateway, and nothing here is a secret: the signing key below exists so
 * the API can start on the owner's own machine, and is useless anywhere else.
 *
 * The demo reuses the golden-master harness's local mongod helper (scripts/golden-master/local-mongo.ts)
 * by pointing its GM_* settings at the demo's own port, data folder and database name. The harness
 * itself is untouched: its defaults (27117, sukaan_golden_master) stay what they were.
 */
import path from "path";

export const REPO_ROOT = path.resolve(__dirname, "..", "..");
export const DEMO_DIR = path.join(REPO_ROOT, ".demo");
export const DEMO_MONGO_PORT = Number(process.env.DEMO_MONGO_PORT || 27127);
export const DEMO_DB_NAME = "sukaan_demo";
export const DEMO_API_PORT = Number(process.env.DEMO_API_PORT || 4000);
export const DEMO_REFS_FILE = path.join(DEMO_DIR, "refs.json");
export const DEMO_UPLOADS_DIR = path.join(DEMO_DIR, "uploads");

/** The demo's own MongoDB data folder (<repo>/.demo/mongo unless DEMO_MONGO_DBPATH says otherwise). */
export const demoMongoDbPath = () => path.resolve(process.env.DEMO_MONGO_DBPATH || path.join(DEMO_DIR, "mongo"));
export const demoDatabaseUrl = () => `mongodb://127.0.0.1:${DEMO_MONGO_PORT}/${DEMO_DB_NAME}?replicaSet=rs0&directConnection=true`;
export const demoApiBase = () => `http://127.0.0.1:${DEMO_API_PORT}/api/v1`;
export const demoApiHealth = () => `http://127.0.0.1:${DEMO_API_PORT}/health`;

/** Not a secret: a fixed key so the demo API can sign logins on one machine. */
const DEMO_SIGNING_KEY = "sukaan-demo-signing-key-for-one-machine-only-never-deploy-this-value";

/**
 * Pin the environment before anything from src/ loads (src/lib/env-validation and src/lib/config
 * call dotenv.config(), which never overrides a variable that is already set, so a .env file on the
 * machine cannot point the demo at another database or a real bucket).
 *
 * `seed` runs the services quietly (NODE_ENV=test: no per-query logging; it is also the environment
 * the golden master runs the same seed under). `serve` starts the API for the owner.
 */
export function applyDemoEnv(mode: "seed" | "serve"): void {
  process.env.GM_MONGO_PORT = String(DEMO_MONGO_PORT);
  process.env.GM_MONGO_DBPATH = demoMongoDbPath();
  process.env.GM_DB_NAME = DEMO_DB_NAME;
  process.env.DATABASE_URL = demoDatabaseUrl();
  process.env.NODE_ENV = mode === "seed" ? "test" : "development";
  process.env.LOGIN_ENV = "development"; // no OTP: there is no SMS or e-mail provider in the demo
  process.env.LOG_LEVEL = process.env.LOG_LEVEL || "info";
  process.env.PORT = String(DEMO_API_PORT);
  process.env.JWT_SECRET_KEY = DEMO_SIGNING_KEY;
  process.env.ENABLED_MODULES = "assoc,sales"; // layer 0: this deployment releases both switched Modules
  process.env.LOCAL_STORAGE_DIR = DEMO_UPLOADS_DIR; // src/lib/digitalocean-spaces.ts: files go to disk
  process.env.AUTOMATION_DISABLED = "true";
  process.env.FRONTEND_URL = "http://localhost:3000";
  process.env.RATE_LIMIT_MAX_REQUESTS = "50000"; // the Dayax click-through alone makes several thousand calls in fifteen minutes
  // Set to empty, not deleted: dotenv would fill a deleted one from a .env file.
  for (const k of [
    "DO_SPACES_ACCESS_KEY_ID",
    "DO_SPACES_SECRET_ACCESS_KEY",
    "REDIS_URL",
    "SMTP_HOST",
    "RESEND_API_KEY",
    "WAAFI_MERCHANT_UID",
    "WAAFI_API_USER_ID",
    "WAAFI_API_KEY",
    "API_PUBLIC_URL",
  ]) {
    process.env[k] = "";
  }
}

/** What the seed leaves behind for the walkthrough: ids only, read from .demo/refs.json. */
export type DemoRefs = {
  seededAt: string;
  companyId: string;
  logins: { admin: string; secondAdmin: string; platform: string; password: string };
  association: { id: string; name: string; payingOwnerPersonId: string; payingOwnerName: string };
  months: { last: string; current: string; currentEnd: string };
  money: { depositAccountId: string; depositAccountName: string; bankMethodId: string };
  plots: {
    sold: { unitId: string; unitNumber: string; dealId: string; holdUnitId: string; holdId: string };
    forWalkthrough: {
      unitId: string;
      unitNumber: string;
      sellerPersonId: string;
      sellerName: string;
      buyerPersonId: string;
      buyerName: string;
      plotNumber: string;
      parcelNumber: string;
      latitude: number;
      longitude: number;
    };
    forHold: {
      unitId: string;
      unitNumber: string;
      sellerPersonId: string;
      sellerName: string;
      buyerPersonId: string;
      buyerName: string;
      plotNumber: string;
      parcelNumber: string;
      latitude: number;
      longitude: number;
    };
  };
};
