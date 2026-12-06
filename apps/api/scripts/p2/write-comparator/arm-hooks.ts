/*
 * P2-02 (issue #100) - THE WRITE COMPARATOR'S TEST-BUILD HOOKS. HARNESS ONLY: loaded by serve-arm.ts,
 * never imported by src/. They are how a scenario makes a request FAIL MIDWAY (a fault, sent to both
 * arms) and how a plant makes ONE arm write something different (a plant, sent to one arm), so the
 * comparator can be shown to catch it. Without one of their request headers they do nothing.
 *
 * MECHANISM: a Prisma middleware ($use) on the base client src/lib/prisma.ts constructed (it keeps it
 * on globalThis.__prisma outside production). On PostgreSQL the exported client is an extension of
 * that base, and its queries run through the base's middleware too. The request's headers reach the
 * middleware through AsyncLocalStorage, opened by serve-arm.ts before the application's app runs.
 *
 * FAULTS (header x-p2-fault: "<Model>.<action>", both arms): that Prisma call throws before it reaches
 * the database. "AuditLog.create" is the declared partial failure of POST /facilities - the Facility
 * row is written, then the audit write fails - so the state it leaves is compared. "Facility.create"
 * on a scenario that declares no fault is the 5xx-on-both plant.
 *
 * PLANTS (header x-p2-plant: <name>, one arm). Each changes exactly what its name says and nothing else:
 *   omitted-column            AuditLog.userRole written as "PLANTED" - a column no response returns.
 *   row-differs-from-response Facility.isActive set false in the database AFTER the create returned,
 *                             so the response still says true - only the table can see it.
 *   audit-json-content        AuditLog.newData.name written with a suffix - JSON content only.
 *   audit-row-dropped         the AuditLog row is not written at all.
 *   extra-model-write         Company.updatedAt touched - a write into a model outside the declared set.
 *   delayed-write             Company.updatedAt touched 1.1 s AFTER the create answered - a write that
 *                             lands between scenarios, outside any request's own window.
 *   clock-skew-90s            Facility.createdAt/updatedAt written 90 s ahead of the real clock (the row,
 *                             the response and the audit image all agree) - only the db-clock window sees it.
 *   extra-response-header     a Set-Cookie on the response (applied by serve-arm.ts, which owns the
 *                             response) - only the header comparison sees it.
 *
 * Every hook that acts appends its name to the request's `fired` list, which serve-arm.ts returns in
 * the x-p2-hooks-fired response header: a plant that never landed is visible as such.
 */
import { AsyncLocalStorage } from "async_hooks";

export const HOOK_HEADERS = { fault: "x-p2-fault", plant: "x-p2-plant", fired: "x-p2-hooks-fired" } as const;
export const PLANTS = [
  "omitted-column",
  "row-differs-from-response",
  "audit-json-content",
  "audit-row-dropped",
  "extra-model-write",
  "delayed-write",
  "clock-skew-90s",
  "extra-response-header",
] as const;

/** The real wall clock: the arms run with Date frozen (freeze-clock.cjs), performance is not. */
const realNow = () => Math.round(performance.timeOrigin + performance.now());

export type HookCtx = { fault: string | null; plant: string | null; fired: string[] };
export const hookContext = new AsyncLocalStorage<HookCtx>();

type Params = { model?: string; action: string; args: Record<string, unknown> };
type Base = {
  $use: (mw: (params: Params, next: (p: Params) => Promise<unknown>) => Promise<unknown>) => void;
  $executeRawUnsafe: (sql: string, ...values: unknown[]) => Promise<number>;
  $runCommandRaw: (cmd: Record<string, unknown>) => Promise<unknown>;
};

export class InjectedFault extends Error {
  constructor(what: string) {
    super(`p2-write-comparator: injected fault at ${what} (a harness hook, declared by the scenario)`);
  }
}

export function installArmHooks(provider: "postgresql" | "mongodb"): void {
  const base = (globalThis as unknown as { __prisma?: Base }).__prisma;
  if (!base || typeof base.$use !== "function") {
    throw new Error("the base Prisma client is not on globalThis.__prisma (NODE_ENV=production?), so the hooks cannot be installed");
  }
  const touch = async (model: "Facility" | "Company", id: string, field: "isActive" | "updatedAt") => {
    if (provider === "postgresql") {
      const table = model === "Facility" ? "facility" : "company";
      const sql = field === "isActive" ? `UPDATE "${table}" SET "is_active" = false WHERE "id" = $1` : `UPDATE "${table}" SET "updated_at" = now() WHERE "id" = $1`;
      const n = await base.$executeRawUnsafe(sql, id);
      if (n !== 1) throw new Error(`plant touched ${n} rows of ${table}`);
    } else {
      const set = field === "isActive" ? { isActive: false } : { updatedAt: { $date: new Date(realNow()).toISOString() } };
      await base.$runCommandRaw({ update: model, updates: [{ q: { _id: { $oid: id } }, u: { $set: set } }] });
    }
  };

  base.$use(async (params, next) => {
    const ctx = hookContext.getStore();
    if (!ctx || (!ctx.fault && !ctx.plant)) return next(params);
    const what = `${params.model}.${params.action}`;
    if (ctx.fault && ctx.fault === what) {
      ctx.fired.push(`fault:${what}`);
      throw new InjectedFault(what);
    }
    if (ctx.plant && params.model === "AuditLog" && params.action === "create") {
      const data = (params.args.data ?? {}) as Record<string, unknown>;
      if (ctx.plant === "omitted-column") {
        ctx.fired.push(`plant:${ctx.plant}`);
        return next({ ...params, args: { ...params.args, data: { ...data, userRole: "PLANTED" } } });
      }
      if (ctx.plant === "audit-json-content" && data.newData && typeof data.newData === "object") {
        ctx.fired.push(`plant:${ctx.plant}`);
        const nd = data.newData as Record<string, unknown>;
        return next({ ...params, args: { ...params.args, data: { ...data, newData: { ...nd, name: `${String(nd.name)} (planted)` } } } });
      }
      if (ctx.plant === "audit-row-dropped") {
        ctx.fired.push(`plant:${ctx.plant}`);
        return { id: "planted-not-written", ...data };
      }
    }
    if (ctx.plant === "clock-skew-90s" && params.model === "Facility" && params.action === "create") {
      const at = new Date(realNow() + 90_000);
      ctx.fired.push(`plant:${ctx.plant}`);
      return next({ ...params, args: { ...params.args, data: { ...(params.args.data as object), createdAt: at, updatedAt: at } } });
    }
    if (ctx.plant && params.model === "Facility" && params.action === "create") {
      const row = (await next(params)) as { id: string; companyId: string };
      if (ctx.plant === "delayed-write") {
        // Fired now (the write is certain to follow); it lands after the response, between scenarios.
        ctx.fired.push(`plant:${ctx.plant}`);
        setTimeout(() => void touch("Company", row.companyId, "updatedAt").catch(() => undefined), 1100);
      }
      if (ctx.plant === "row-differs-from-response") {
        await touch("Facility", row.id, "isActive");
        ctx.fired.push(`plant:${ctx.plant}`);
      }
      if (ctx.plant === "extra-model-write") {
        await touch("Company", row.companyId, "updatedAt");
        ctx.fired.push(`plant:${ctx.plant}`);
      }
      return row;
    }
    return next(params);
  });
}
