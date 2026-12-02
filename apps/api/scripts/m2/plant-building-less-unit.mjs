#!/usr/bin/env node
/*
 * Ticket 68 - THE FIXTURE PLANT: a Unit whose OPTIONAL building is MISSING (ADR-028 allows
 * `buildingId` null, but no lane fixture has ever contained such a Unit, so the four
 * `orderBy: { building: { name } }` sites were never exercised by any comparison).
 *
 * It writes the LANE'S OWN SOURCE COPY ONLY (M2_LANE_MONGO_SRC_DB on M2_LANE_MONGO_URI),
 * between the retake's `source` and `lane` steps - NEVER sukaan_b23_test (which this process
 * cannot even reach: no M2_SOURCE_* variable is read here). fixture-lane.ts then carries the
 * planted document into BOTH compared sides, like every other fixture row.
 *
 * The plant: the first Unit of the copy (by _id) is CLONED - same company, same flags, so every
 * `where` that matched the clone source matches the plant - with a fresh ObjectId, a unitNumber
 * of its own, and the `buildingId` field REMOVED (missing, the shape MongoDB's own writers leave;
 * the raw-driver arm of the ticket's measurement tells missing and explicit null apart). The
 * clone source's RentalProfile (pm_rental_profiles) is cloned onto the planted Unit too: Phase 0
 * step 9 makes a Unit WITHOUT one a 500 (RentalProfileMissingError) on WHICHEVER arm pages it
 * into view - the first control run measured exactly that - and two arms 500ing identically
 * would "agree" without ever exercising the sort this ticket fixes.
 *
 * ASSERTED, not assumed: after the insert the copy holds exactly one Unit without `buildingId`,
 * it is the planted _id, the read-back carries no `buildingId` key, and exactly one RentalProfile
 * points at it.
 *
 * Usage: node scripts/m2/plant-building-less-unit.mjs
 * Exit: 0 planted and asserted; 1 the plant did not land; 2 could not answer.
 */
import { MongoClient, ObjectId } from "mongodb";

const PLANT_UNIT_NUMBER = "T68-NO-BUILDING";
const cannot = (m) => { console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: m })); process.exit(2); };
const fail = (m) => { console.log(JSON.stringify({ verdict: "FAIL", reason: m })); process.exit(1); };

const uri = process.env.M2_LANE_MONGO_URI || cannot("M2_LANE_MONGO_URI unset");
const srcDb = process.env.M2_LANE_MONGO_SRC_DB || cannot("M2_LANE_MONGO_SRC_DB unset");

const mc = new MongoClient(uri, { directConnection: true });
await mc.connect();
try {
  const col = mc.db(srcDb).collection("Unit");
  const total = await col.countDocuments({});
  if (total === 0) fail(`the lane copy ${srcDb} holds no Unit at all - run the retake's source step first`);
  const already = await col.countDocuments({ buildingId: { $exists: false } });
  const alreadyNull = await col.countDocuments({ buildingId: { $type: "null" } });
  if (already + alreadyNull > 0) fail(`${srcDb} already holds ${already} missing + ${alreadyNull} null buildingId Unit(s); this plant runs once on a fresh copy`);
  const dupe = await col.countDocuments({ unitNumber: PLANT_UNIT_NUMBER });
  if (dupe > 0) fail(`${srcDb} already holds a Unit numbered ${PLANT_UNIT_NUMBER}`);

  const source = await col.find({}).sort({ _id: 1 }).limit(1).next();
  if (!source) cannot("could not read the clone source back");
  const planted = { ...source, _id: new ObjectId(), unitNumber: PLANT_UNIT_NUMBER };
  delete planted.buildingId;
  await col.insertOne(planted);

  const after = await col.countDocuments({ buildingId: { $exists: false } });
  if (after !== 1) fail(`THE PLANT DID NOT LAND: ${after} Unit(s) without buildingId after the insert`);
  const readBack = await col.findOne({ unitNumber: PLANT_UNIT_NUMBER });
  if (!readBack || String(readBack._id) !== String(planted._id)) fail("THE PLANT DID NOT LAND: the read-back is not the planted document");
  if ("buildingId" in readBack) fail("THE PLANT DID NOT LAND: the read-back still carries a buildingId key");

  // The RentalProfile (Phase 0 step 9: every Unit a route pages into view must have one).
  const profiles = mc.db(srcDb).collection("pm_rental_profiles");
  const sourceProfile = await profiles.findOne({ unitId: source._id });
  if (!sourceProfile) cannot(`the clone source Unit ${source._id} has no RentalProfile to clone`);
  await profiles.insertOne({ ...sourceProfile, _id: new ObjectId(), unitId: planted._id });
  const profileCount = await profiles.countDocuments({ unitId: planted._id });
  if (profileCount !== 1) fail(`THE PLANT DID NOT LAND: ${profileCount} RentalProfile(s) point at the planted Unit`);

  console.log(JSON.stringify({
    verdict: "PASS",
    db: srcDb,
    plantedId: String(planted._id),
    unitNumber: PLANT_UNIT_NUMBER,
    cloneSourceId: String(source._id),
    cloneSourceUnitNumber: source.unitNumber,
    rentalProfileCloned: true,
    companyId: String(planted.companyId),
    unitsBefore: total,
    unitsAfter: await col.countDocuments({}),
  }, null, 2));
  process.exit(0);
} finally {
  await mc.close();
}
