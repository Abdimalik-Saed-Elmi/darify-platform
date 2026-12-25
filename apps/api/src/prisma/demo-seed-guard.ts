/**
 * When the demo seed (scripts/seed-demo-company.ts) may run: only with an
 * explicit confirmation, and only on a local database unless remote use is
 * explicitly allowed. The production host (from server/.env) is named as such.
 * And the phone number it writes (demoPhone).
 */
import { validatePhone } from "@/utils/validators";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);

/** The hosts of a MongoDB connection string (credentials, ports and database dropped). */
export function mongoHosts(url: string | undefined | null): string[] {
  if (!url) return [];
  const withoutScheme = url.trim().replace(/^mongodb(\+srv)?:\/\//i, "");
  const authority = withoutScheme.split(/[/?]/)[0];
  const hosts = authority.slice(authority.lastIndexOf("@") + 1);
  return hosts
    .split(",")
    .map((h) => (h.startsWith("[") ? h.slice(0, h.indexOf("]") + 1) : h.split(":")[0]).toLowerCase())
    .filter(Boolean);
}

export type DemoSeedDecision =
  | { ok: true; hosts: string[]; isProduction: boolean }
  | { ok: false; hosts: string[]; reason: string };

export function decideDemoSeedRun(input: {
  databaseUrl: string | undefined | null;
  productionUrl: string | undefined | null;
  confirmed: boolean;
  allowRemote: boolean;
}): DemoSeedDecision {
  const hosts = mongoHosts(input.databaseUrl);
  if (hosts.length === 0) return { ok: false, hosts, reason: "DATABASE_URL is not set." };
  const production = mongoHosts(input.productionUrl);
  const isProduction = hosts.some((h) => production.includes(h));
  const isLocal = hosts.every((h) => LOCAL_HOSTS.has(h));
  if (isProduction && !input.allowRemote) {
    return {
      ok: false,
      hosts,
      reason: `${hosts.join(", ")} is the production host in server/.env. Point DATABASE_URL at a local test database.`,
    };
  }
  if (!isLocal && !input.allowRemote) {
    return {
      ok: false,
      hosts,
      reason: `${hosts.join(", ")} is not a local database. Add --allow-remote to seed a remote test database.`,
    };
  }
  if (!input.confirmed) {
    return { ok: false, hosts, reason: "Nothing done: re-run with --confirm-demo to create the demo Company." };
  }
  return { ok: true, hosts, isProduction };
}

/**
 * The phone number the demo seeds write (scripts/seed-demo-company.ts, scripts/upgrade-xamar-demo.ts): the setting
 * DEMO_SEED_PHONE, to send the demo's messages to a phone of your own, or the placeholder when it is not set.
 *
 * The placeholder has the length and the form of a number in Somalia, and nobody can have it: 0 is what is dialled before a
 * national number, so none begins with it.
 */
export const PLACEHOLDER_PHONE = "+252000000000";

export function demoPhone(setting = process.env.DEMO_SEED_PHONE): string {
  const phone = setting?.trim();
  if (!phone) return PLACEHOLDER_PHONE;
  if (!validatePhone(phone)) throw new Error("DEMO_SEED_PHONE is not a phone number: digits, at least seven, with + in front of the country's code.");
  return phone;
}
