import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * AN ADDRESS NO ROUTE SERVES GETS THE APP'S OWN 404, UNDER EVERY MOUNT (ADR-060).
 *
 * The Express routers of the mounts below held their guards after their last route left for NestJS, so an address nobody
 * serves was refused (401, 403) before the 404. The routers are gone, and the answer is the 404 at once: the same body and
 * the same headers, CORS included, as anywhere else in the API. What a served route answers is not changed by it, which the
 * second half holds: one served address of each mount still refuses a caller who is not signed in.
 *
 * Nothing here signs in. A guard in front of an unknown address would answer 401, so a 404 says that none is left.
 * /settings is not listed: its Express router still serves one route, and refuses in front of its unknown addresses.
 */
vi.hoisted(() => {
  process.env.JWT_SECRET_KEY ||= "unknown-address-test-secret-at-least-32-chars";
});
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { comparable, send, startArms, type Arms, type RawAnswer } from "@/test-support/gateway-arms";

const ORIGIN = "http://localhost:3000"; // on the app's whitelist unconditionally
let arms: Arms;
let callers = 0;

beforeAll(async () => {
  const { createLegacyExpressApp } = await import("@/legacy-express-app");
  const { createGateway } = await import("@/gateway/create-gateway");
  arms = await startArms(() => createLegacyExpressApp().app as never, (legacy) => createGateway(legacy, { logger: false }));
}, 180_000);
afterAll(() => arms?.close());

/** Each request from an address of its own, so no answer differs by what the general limit has left. */
const ask = (base: string, method: string, path: string, headers: Record<string, string>) =>
  send(base, { method, path, headers: { ...headers, "x-forwarded-for": `10.0.${callers >> 8}.${callers++ & 255}` } });
const header = (a: RawAnswer, name: string) => a.headers.find(([k]) => k.toLowerCase() === name)?.[1];
/** Every header but the two that follow from the body, which holds the address asked for. */
const besideTheBody = (a: RawAnswer) => a.headers.filter(([k]) => !["content-length", "etag"].includes(k.toLowerCase()));

const MOUNTS = ["auth", "global", "admin", "admin/sales", "admin/financial/payments/one/two", "manager", "manager/financial/payments/one/two", "tenant", "property-owner", "utility"];

describe("an address no route serves", () => {
  it.each(MOUNTS)("/api/v1/%s: the app's own 404, its body and its headers, whoever asks", async (mount) => {
    const path = `/api/v1/${mount}/no-such-address?x=1`;
    for (const method of ["GET", "POST", "DELETE"]) {
      for (const asking of [{ origin: ORIGIN }, { origin: ORIGIN, authorization: "Bearer not-a-jwt" }, {}] as Record<string, string>[]) {
        const elsewhere = await ask(arms.after, method, "/api/v1/no-such-address?x=1", asking);
        const a = await ask(arms.after, method, path, asking);
        const what = `${method} ${path} ${JSON.stringify(asking)}`;
        expect([a.status, JSON.parse(a.body.toString("utf8"))], what).toEqual([404, { error: "Route not found", path }]);
        expect(besideTheBody(a), what).toEqual(besideTheBody(elsewhere));
        expect([header(a, "access-control-allow-origin"), header(a, "access-control-allow-credentials")], what).toEqual([asking.origin, "true"]);
        // The Express app alone, without NestJS in front of it, says the same.
        expect(comparable(await ask(arms.before, method, path, asking)), what).toEqual(comparable(a));
      }
    }
  });

  it.each(["global/plans", "admin/buildings", "admin/sales/listings", "admin/financial/payments", "manager/buildings", "tenant/invoices", "property-owner/units", "utility/bills"])(
    "/api/v1/%s, which is served, still refuses a caller who is not signed in",
    async (route) => {
      const a = await ask(arms.after, "GET", `/api/v1/${route}`, { origin: ORIGIN });
      expect([a.status, JSON.parse(a.body.toString("utf8")).code]).toEqual([401, "NO_TOKEN"]);
    },
  );
});
