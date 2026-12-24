/**
 * Test-only (ADR-060): THE READ ROUTES OF A GROUP ANSWER ON NESTJS WHAT THEY ANSWERED ON EXPRESS, on the same PostgreSQL rows.
 *
 * A group of pg-save-routes.ts may name its reads. Each ask is sent through the gateway to the app on the group's own
 * schema, and its answer - the status and the body - must equal the one RECORDED from Express before the routes moved:
 *
 *   1. Write the cases while Express still serves the routes, and record its answers:
 *        RECORD_READ_ROUTES=1 LEDGER_TOTALS_PG_URL=... vitest run <the group's test file>
 *      Commit the recording before the commit that moves the routes.
 *   2. Move the routes. Without the variable every answer must equal its recording, and no table may change.
 *
 * A route's asks hold at least: the usual sender, one wrong role, another Company's record and one bad input.
 * An id the seed did not choose (a cuid, or 24 hex digits that are not a `hexId`) is replaced by its order of appearance in the answer, so a
 * recording does not depend on ids made at seeding time. The clock is fixed by pg-save-routes.ts, but only for JavaScript:
 * Prisma's engine stamps `@updatedAt` with the real clock. So a time between the start of the test file and now is
 * recorded as "<the real clock>"; a time the seed chose is recorded as it is.
 */
import fs from "fs";
import path from "path";
import type { Actor, Answer, Mount } from "./pg-save-routes";

export type ReadAsk = {
  /** What the ask proves, short. It is part of the recording's key: unique within its route. */
  why: string;
  /** Who asks. Not given: the mount's usual sender. null: nobody is signed in. */
  actor?: Actor | null;
  params?: Record<string, string>;
  /** The path as it is sent, below the mount, where its spelling is what is asked (a trailing slash). Default: the route's own. Only its case and a trailing slash may differ. */
  path?: string;
  query?: string;
  /** The mounts this ask is sent on, where it is not every mount of its route. */
  mounts?: Mount[];
};

export type ReadRouteCase = {
  /** "GET /inventory/items/:itemId", below the mount. */
  route: string;
  /** Default: admin and manager, which share their handlers. */
  mounts?: Mount[];
  asks: ReadAsk[];
  /** Every table the asks change, as "+added ~changed -gone". Not given: a read changes nothing. */
  writes?: Record<string, string>;
  /**
   * Lists of the body that the route gives in no order of its own (its query has no ORDER BY), as dotted paths below the
   * body: "data.openInvoices". PostgreSQL may give such rows in any order, so they are recorded and compared in the order
   * of their text. Which rows they are, and every value of each, is still compared.
   */
  unordered?: string[];
};

export type ReadRoutes = {
  /** The recording's file, beside the test: path.join(__dirname, "__recordings__", "<group>-reads.json"). */
  recording: string;
  cases: ReadRouteCase[];
  /** Full route ("GET /api/v1/admin/...") that NestJS serves in this group -> why it is not asked here. */
  named?: Record<string, string>;
};

export type Recorded = { status: number; body: unknown };

export const RECORDING_READS = process.env.RECORD_READ_ROUTES === "1";

/** The real clock, which the fixed `Date` of pg-save-routes.ts hides. */
export const realNow = (): number => performance.timeOrigin + performance.now();

/**
 * The answer as it is recorded: ids the seed did not choose become "<id 1>", "<id 2>" in order of appearance, and a time
 * the real clock gave since `since` (a minute's margin either side) becomes "<the real clock>".
 */
export function recordable(answer: Answer, since: number): Recorded {
  const seen = new Map<string, string>();
  const until = realNow() + 60_000;
  const timed = answer.text.replace(/\b\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z\b/g, (at) => {
    const ms = Date.parse(at);
    return ms >= since - 60_000 && ms <= until ? "<the real clock>" : at;
  });
  const text = timed.replace(/\b(?:[0-9a-f]{24}|c[a-z0-9]{24})\b/g, (id) => {
    if (/^0{12}/.test(id)) return id;
    if (!seen.has(id)) seen.set(id, `<id ${seen.size + 1}>`);
    return seen.get(id)!;
  });
  return { status: answer.status, body: /^\s*[[{]/.test(text) ? JSON.parse(text) : text };
}

/** The answer with each list named in `paths` put in the order of its rows' text; a path that names no list is left alone. */
export function withListsInTextOrder(answer: Recorded, paths: string[] = []): Recorded {
  for (const path of paths) {
    const keys = path.split(".");
    let at = answer.body as Record<string, unknown> | undefined;
    for (const key of keys.slice(0, -1)) at = at?.[key] as Record<string, unknown> | undefined;
    const last = keys[keys.length - 1];
    const list = at?.[last];
    if (at && Array.isArray(list)) at[last] = list.map((row) => [JSON.stringify(row), row] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, row]) => row);
  }
  return answer;
}

export const readKey = (mount: Mount, route: string, why: string) => `${mount} | ${route} | ${why}`;

export function loadRecording(file: string): Record<string, Recorded> {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
}

export function saveRecording(file: string, answers: Record<string, Recorded>): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sorted = Object.fromEntries(Object.keys(answers).sort().map((k) => [k, answers[k]]));
  fs.writeFileSync(file, JSON.stringify(sorted, null, 2) + "\n");
}

type Inventory = { nestServed: Array<{ route: string }>; groups: Array<{ paths: string[] }> };

/**
 * Why the group's reads are not covered; empty when they are. Every read of the group that NestJS serves must be asked
 * here or named with a reason, so a read cannot move without its comparison. A read still on Express may be asked.
 */
export function readCoverageProblems(group: RegExp, asked: string[], named: Record<string, string>, inv: Inventory): string[] {
  const onNest = inv.nestServed.map((r) => r.route).filter((r) => r.startsWith("GET ") && group.test(r));
  const known = new Set([...onNest, ...inv.groups.flatMap((g) => g.paths)]);
  const problems: string[] = [];
  for (const r of onNest) if (!asked.includes(r) && !(r in named)) problems.push(`${r} is served by NestJS and is neither asked nor named`);
  for (const r of asked) {
    if (r in named) problems.push(`${r} is both asked and named`);
    if (!known.has(r)) problems.push(`${r} is asked but is not a read of the inventory`);
  }
  for (const [r, why] of Object.entries(named)) {
    if (!known.has(r)) problems.push(`${r} is named but is not a read of the inventory`);
    if (why.trim().length < 20) problems.push(`${r} is named without a reason`);
  }
  return problems;
}

/** What is wrong with a route's asks: none, two of one `why`, or a `path` that is more than another spelling of the route's. */
export function askProblems(c: ReadRouteCase): string[] {
  const whys = c.asks.map((a) => a.why);
  const problems: string[] = [];
  if (new Set(whys).size !== whys.length) problems.push(`${c.route}: two asks share a "why"`);
  if (!c.asks.length) problems.push(`${c.route}: no ask`);
  // Its :params stay as they are written in the route: a value there could be the path of another route.
  const own = c.route.split(" ")[1].toLowerCase();
  for (const { why, path: sent } of c.asks) {
    if (sent !== undefined && sent.toLowerCase().replace(/\/$/, "") !== own) problems.push(`${c.route}: "${why}" is sent to ${sent}, which is not the route's path`);
  }
  return problems;
}
