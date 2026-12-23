/**
 * WHAT "AN ID" LOOKS LIKE, for the database this process was built for.
 *
 * A hand-written `/^[0-9a-f]{24}$/i` is a MongoDB ObjectId, and ADR-055 translated `@db.ObjectId` to
 * `cuid()` on PostgreSQL (the old hex is kept in `legacy_id`, which no application code looks up). So
 * on PostgreSQL every real row's id fails that regex and a read answers "must be an id" (400) for a
 * record that exists - M2 lane m2-tenancy-people found it on GET /admin/persons/:personId.
 *
 * On MongoDB this is EXACTLY the regex it replaces, so nothing there changes. On PostgreSQL it is
 * EITHER shape a row's id can have there:
 *   - `c` followed by 24 lowercase letters or digits: what Prisma's `cuid()` default writes;
 *   - 24 lowercase hex characters: what the application ITSELF writes on PostgreSQL when it chooses
 *     the id - `new ObjectId().toHexString()` for an Association founded by a building attachment
 *     (business/assoc/building-attachment.service.ts), `newStockRecordId()` (services/stock/stock.service.ts),
 *     and the sha256 slice of `companySelfPersonId()` (business/core/person.service.ts). Refusing those
 *     would answer 400 for rows the application wrote (ticket 54 review). The writers are unchanged:
 *     which id a writer should choose is id policy, not this file's question.
 * Either way a malformed id is still refused before any query, which is what the validator was for.
 *
 * WHICH DATABASE: lib/db-provider.ts, the one place SUKAAN_DB is read (as utils/mongo-filters.ts).
 */
import { usePostgres } from "@/lib/db-provider";

const MONGO_OBJECT_ID = /^[0-9a-f]{24}$/i;
const POSTGRES_RECORD_ID = /^(?:c[a-z0-9]{24}|[0-9a-f]{24})$/;

/** The id pattern of the database this process's Prisma client was built for. */
export const RECORD_ID_PATTERN: RegExp = usePostgres ? POSTGRES_RECORD_ID : MONGO_OBJECT_ID;

const SAMPLE_OBJECT_ID = "6afd5936cb73743928a01e33";

/**
 * A SITE'S OWN ObjectId regex, provider-aware (ticket 54). Sites spell the ObjectId regex several
 * ways - `/^[a-f0-9]{24}$/i`, `/^[0-9a-fA-F]{24}$/`, `/^[a-f\d]{24}$/i` - so on MongoDB this hands
 * back THE VERY OBJECT the site wrote: its `.source` and `.flags` stay byte-identical, and no site's
 * MongoDB behaviour can move. On PostgreSQL it is RECORD_ID_PATTERN's PostgreSQL arm.
 *
 * The argument is checked when the module loads - a guard against authoring mistakes, not a proof of
 * regex equivalence. It must accept an ObjectId, carry no `m` flag (with `m`, `^`/`$` match at line
 * breaks, so "id\nanything" passes), and refuse: the id with a non-hex letter at the start, middle and
 * end; 23 and 25 hex characters (the 25th at either end); text before or after it; a line break after
 * it; and "". A pattern that accepts anything - `/.*\/` written by mistake - throws here instead of
 * answering every request.
 */
export function recordIdPattern(mongo: RegExp): RegExp {
  const probe = new RegExp(mongo.source, mongo.flags.replace(/[gy]/g, ""));
  const id = SAMPLE_OBJECT_ID;
  const withAt = (i: number, ch: string) => `${id.slice(0, i)}${ch}${id.slice(i + 1)}`;
  const mustRefuse = [
    withAt(0, "g"),
    withAt(12, "g"),
    withAt(23, "z"),
    id.slice(1),
    `${id}0`,
    `0${id}`,
    `x${id}`,
    `${id}x`,
    `${id}\nx`,
    "",
  ];
  const shaped = !mongo.flags.includes("m") && probe.test(id) && mustRefuse.every((s) => !probe.test(s));
  if (!shaped) throw new Error(`recordIdPattern: /${mongo.source}/${mongo.flags} is not an anchored 24-hex ObjectId pattern`);
  return usePostgres ? POSTGRES_RECORD_ID : mongo;
}
