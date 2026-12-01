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
