/*
 * Data import, step 3: runs the Phase 0 backfills, in the order the code fixes, on the database that
 * DATABASE_URL names. prepare.ts starts it, on the staging copy only.
 */
import prisma from "../../../src/lib/prisma";
import backfills from "../../phase0-through-step9-with-8";

backfills(prisma)
  .catch((error) => {
    process.stderr.write(`${String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
