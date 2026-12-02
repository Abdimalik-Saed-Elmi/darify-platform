/**
 * WHAT "AN ID" LOOKS LIKE, for the database this process was built for.
 *
 * A hand-written `/^[0-9a-f]{24}$/i` is a MongoDB ObjectId, and ADR-055 translated `@db.ObjectId` to
 * `cuid()` on PostgreSQL (the old hex is kept in `legacy_id`, which no application code looks up). So
 * on PostgreSQL every real row's id fails that regex and a read answers "must be an id" (400) for a
 * record that exists - M2 lane m2-tenancy-people found it on GET /admin/persons/:personId.
 *
 * On MongoDB this is EXACTLY the regex it replaces, so nothing there changes. On PostgreSQL it is the
 * shape Prisma's `cuid()` writes: `c` followed by 24 lowercase letters or digits. Either way a
 * malformed id is still refused before any query, which is what the validator was for.
 *
 * WHICH DATABASE: lib/db-provider.ts, the one place SUKAAN_DB is read (as utils/mongo-filters.ts).
 */
import { usePostgres } from "@/lib/db-provider";

const MONGO_OBJECT_ID = /^[0-9a-f]{24}$/i;
const POSTGRES_CUID = /^c[a-z0-9]{24}$/;

/** The id pattern of the database this process's Prisma client was built for. */
export const RECORD_ID_PATTERN: RegExp = usePostgres ? POSTGRES_CUID : MONGO_OBJECT_ID;

const SAMPLE_OBJECT_ID = "6afd5936cb73743928a01e33";

/**
 * A SITE'S OWN ObjectId regex, provider-aware (ticket 54). Sites spell the ObjectId regex several
 * ways - `/^[a-f0-9]{24}$/i`, `/^[0-9a-fA-F]{24}$/`, `/^[a-f\d]{24}$/i` - so on MongoDB this hands
 * back THE VERY OBJECT the site wrote: its `.source` and `.flags` stay byte-identical, and no site's
 * MongoDB behaviour can move. On PostgreSQL it is the cuid() shape, as RECORD_ID_PATTERN.
 *
 * The argument is checked when the module loads: it must accept an ObjectId, and refuse the same id
 * with one non-hex character, 23 hex characters, 25, and an id with text before it. A pattern that
 * accepts anything - `/.*\/` written by mistake - throws here instead of answering every request.
 */
export function recordIdPattern(mongo: RegExp): RegExp {
  const probe = new RegExp(mongo.source, mongo.flags.replace(/[gy]/g, ""));
  const midNonHex = `${SAMPLE_OBJECT_ID.slice(0, 12)}g${SAMPLE_OBJECT_ID.slice(13)}`;
  const shaped =
    probe.test(SAMPLE_OBJECT_ID) &&
    !probe.test(midNonHex) &&
    !probe.test(SAMPLE_OBJECT_ID.slice(1)) &&
    !probe.test(`${SAMPLE_OBJECT_ID}0`) &&
    !probe.test(`x${SAMPLE_OBJECT_ID}`) &&
    !probe.test("");
  if (!shaped) throw new Error(`recordIdPattern: /${mongo.source}/${mongo.flags} is not an anchored 24-hex ObjectId pattern`);
  return usePostgres ? POSTGRES_CUID : mongo;
}
