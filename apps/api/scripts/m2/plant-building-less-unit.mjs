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
 * The plant: a Unit of the copy is CLONED - same company, same flags, so every `where` that
 * matched the clone source matches the plant - with a fresh ObjectId, a unitNumber of its own, and
 * the `buildingId` field REMOVED (missing, the shape MongoDB's own writers leave; the raw-driver
 * arm of the ticket's measurement tells missing and explicit null apart). The clone source's
 * RentalProfile (pm_rental_profiles) is cloned onto the planted Unit too: Phase 0 step 9 makes a
 * Unit WITHOUT one a 500 (RentalProfileMissingError) on WHICHEVER arm pages it into view - the
 * first control run measured exactly that - and two arms 500ing identically would "agree" without
 * ever exercising the sort this ticket fixes.
 *
 * ASSERTED, not assumed: after the insert the copy holds exactly one Unit without `buildingId`,
 * it is the planted _id, the read-back carries no `buildingId` key, and exactly one RentalProfile
 * points at it.
 *
 * TICKET 69 adds ONE OPT-IN ARM, off unless T69_PLANT_OWNERSHIP=1: an Ownership cloned onto the
 * planted Unit, so admin/manager `owners/:ownerId/units` - which reads Units THROUGH Ownership -
 * can return a building-less row at all (ticket 68's plant carried no Ownership, so that route
 * could not exercise the defect). The arm also narrows the CLONE SOURCE; see its comment.
 *
 * Usage: node scripts/m2/plant-building-less-unit.mjs        (ticket 68's plant, unchanged)
 *        T69_PLANT_OWNERSHIP=1 node scripts/m2/plant-building-less-unit.mjs
 * Exit: 0 planted and asserted; 1 the plant did not land; 2 could not answer.
 */
import { MongoClient, ObjectId } from "mongodb";

const PLANT_UNIT_NUMBER = "T68-NO-BUILDING";
const cannot = (m) => { console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: m })); process.exit(2); };
const fail = (m) => { console.log(JSON.stringify({ verdict: "FAIL", reason: m })); process.exit(1); };

const uri = process.env.M2_LANE_MONGO_URI || cannot("M2_LANE_MONGO_URI unset");
const srcDb = process.env.M2_LANE_MONGO_SRC_DB || cannot("M2_LANE_MONGO_SRC_DB unset");
const withOwnership = process.env.T69_PLANT_OWNERSHIP === "1";
/*
 * TICKET 69: UNDER THE OPT-IN THE PLANTED _ids ARE FIXED, not fresh ObjectIds. Two from-nothing
 * builds must be comparable by compare-two-reports.mjs, which compares every request's URL pair -
 * and a per-Unit route's URL carries the Unit's id. With a fresh ObjectId each build the two
 * reports disagree on perRequest for no reason but the plant, and the stability check then has to
 * be read as prose instead of as an exit code. MEASURED FIRST: the two PASS builds of 3 December
 * taken with fresh ObjectIds agreed on verdict, coverage and every difference by key AND content
 * sha and disagreed ONLY on perRequest, so the declarations do not depend on these values. The
 * 6b1169 prefix keeps the planted ids sorting AFTER every fixture id (6afd59...), exactly where a
 * fresh ObjectId sorted, so no id-ordered read changes its order under this fix.
 */
const FIXED_IDS = {
  unit: "6b11690000000000000069a1",
  rentalProfile: "6b11690000000000000069a2",
  ownership: "6b11690000000000000069a3",
};
const plantId = (what) => (withOwnership ? new ObjectId(FIXED_IDS[what]) : new ObjectId());

const mc = new MongoClient(uri, { directConnection: true });
await mc.connect();
try {
  const col = mc.db(srcDb).collection("Unit");
  const total = await col.countDocuments({});
  if (total === 0) fail(`the lane copy ${srcDb} holds no Unit at all - run the retake's source step first`);
  const already = await col.countDocuments({ buildingId: { $exists: false } });
  const alreadyNull = await col.countDocuments({ buildingId: { $type: "null" } });
  if (already + alreadyNull > 0) fail(`${srcDb} already holds ${already} missing + ${alreadyNull} null buildingId Unit(s); this plant runs once on a fresh copy`);
  if (withOwnership) {
    for (const [what, id] of Object.entries(FIXED_IDS)) {
      const coll = what === "unit" ? "Unit" : what === "rentalProfile" ? "pm_rental_profiles" : "Ownership";
      const taken = await mc.db(srcDb).collection(coll).countDocuments({ _id: new ObjectId(id) });
      if (taken !== 0) fail(srcDb + "." + coll + " already holds a document with the planted _id " + id);
    }
  }
  const dupe = await col.countDocuments({ unitNumber: PLANT_UNIT_NUMBER });
  if (dupe > 0) fail(`${srcDb} already holds a Unit numbered ${PLANT_UNIT_NUMBER}`);

  // TICKET 68: the first Unit by _id.
  //
  // TICKET 69 (T69_PLANT_OWNERSHIP=1): the first Unit by _id that is held by EXACTLY ONE active
  // Ownership, has NO ACTIVE LEASE, and carries exactly one RentalProfile. The planted Unit has no
  // Lease of its own (the fixture's leases point at the clone source), so the three OCCUPANCY
  // CACHES the clone carries - Unit.status (the ADR-018 mirror), RentalProfile.status and
  // Ownership.occupancyType (ADR-005) - must already hold the values a LEASE-LESS Unit derives.
  // MEASURED, NOT ASSUMED: cloning the copy's first Unit (101, which has an active lease, so
  // status OCCUPIED and occupancyType RENTAL) made the first read of
  // GET /api/v1/admin/units/:unitId/assignment HEAL both caches - unit-occupancy.service.ts:46 and
  // business/core/ownership.service.ts:99 write ONLY when the cache differs from the derived value -
  // one write per side, each stamped with its own engine's wall clock, which the comparator
  // reported as two undeclared `updatedAt` differences on the planted rows. That control run is
  // committed: docs/docs/findings/M2-ticket69-planted-reruns-1203/core-admin/control-cache-heal.
  // A SOLE holder is required for a second reason: a joint set's member carries an ownerShare that
  // does not sum to 10000 on its own (ADR-042), and cloning one would plant a share set of one
  // member holding a fraction.
  let source = null;
  if (!withOwnership) {
    source = await col.find({}).sort({ _id: 1 }).limit(1).next();
  } else {
    const owns0 = mc.db(srcDb).collection("Ownership");
    const leases0 = mc.db(srcDb).collection("Lease");
    const profiles0 = mc.db(srcDb).collection("pm_rental_profiles");
    for await (const u of col.find({}).sort({ _id: 1 })) {
      if ((await owns0.countDocuments({ unitId: u._id, isActive: true, isDeleted: false })) !== 1) continue;
      if ((await leases0.countDocuments({ unitId: u._id, isDeleted: false, status: "ACTIVE" })) !== 0) continue;
      if ((await profiles0.countDocuments({ unitId: u._id })) !== 1) continue;
      source = u;
      break;
    }
    if (!source) cannot(`${srcDb} holds no Unit that is held by exactly one active Ownership, has no active Lease and carries exactly one RentalProfile`);
  }
  if (!source) cannot("could not read the clone source back");
  const planted = { ...source, _id: plantId("unit"), unitNumber: PLANT_UNIT_NUMBER };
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
  await profiles.insertOne({ ...sourceProfile, _id: plantId("rentalProfile"), unitId: planted._id });
  const profileCount = await profiles.countDocuments({ unitId: planted._id });
  if (profileCount !== 1) fail(`THE PLANT DID NOT LAND: ${profileCount} RentalProfile(s) point at the planted Unit`);

  // ---- TICKET 69, OPT-IN: AN OWNERSHIP ON THE PLANTED UNIT -------------------------------------
  // `owners/:ownerId/units` reads Units THROUGH Ownership (OwnerProfileController.listOwnerUnits,
  // orderBy { unit: { building: { name } } }), so without this the building-less Unit cannot appear
  // on that route at all. The clone source Unit's OWN Ownership is cloned, which the selection
  // above has already proved to be the Unit's only active one.
  let ownership = null;
  if (withOwnership) {
    const owns = mc.db(srcDb).collection("Ownership");
    const existing = await owns.countDocuments({ unitId: planted._id });
    if (existing !== 0) fail(`${srcDb} already holds ${existing} Ownership(s) on the planted Unit`);
    const src = await owns.findOne({ unitId: source._id, isActive: true, isDeleted: false });
    if (!src) cannot(`the clone source Unit ${source._id} has no active Ownership to clone`);
    const holders = await owns.countDocuments({ unitId: source._id, isActive: true, isDeleted: false });
    if (holders !== 1) fail(`the clone source Unit ${source._id} is held by ${holders} active Ownership(s); the plant clones a SOLE holder only`);
    const plantedOwnership = { ...src, _id: plantId("ownership"), unitId: planted._id };
    await owns.insertOne(plantedOwnership);
    const onPlant = await owns.find({ unitId: planted._id }).toArray();
    if (onPlant.length !== 1) fail(`THE PLANT DID NOT LAND: ${onPlant.length} Ownership(s) point at the planted Unit`);
    if (String(onPlant[0]._id) !== String(plantedOwnership._id)) fail("THE PLANT DID NOT LAND: the Ownership read back is not the planted one");
    if (String(onPlant[0].ownerId) !== String(src.ownerId)) fail("THE PLANT DID NOT LAND: the planted Ownership does not carry the clone source's ownerId");
    if (String(onPlant[0].unitId) !== String(planted._id)) fail("THE PLANT DID NOT LAND: the planted Ownership does not point at the planted Unit");
    ownership = {
      plantedOwnershipId: String(plantedOwnership._id),
      cloneSourceOwnershipId: String(src._id),
      ownerId: String(src.ownerId),
      companyId: String(src.companyId),
      ownerShare: src.ownerShare === undefined ? null : src.ownerShare,
      occupancyType: src.occupancyType === undefined ? null : src.occupancyType,
      activeLeasesOnCloneSource: 0,
      ownershipsOnPlantedUnit: onPlant.length,
      ownershipsInCopy: await owns.countDocuments({}),
    };
  }

  console.log(JSON.stringify({
    verdict: "PASS",
    db: srcDb,
    plantedId: String(planted._id),
    unitNumber: PLANT_UNIT_NUMBER,
    cloneSourceId: String(source._id),
    cloneSourceUnitNumber: source.unitNumber,
    cloneSourceStatus: source.status === undefined ? null : source.status,
    rentalProfileCloned: true,
    rentalProfileStatus: sourceProfile.status === undefined ? null : sourceProfile.status,
    ownershipPlanted: ownership !== null,
    ownership,
    companyId: String(planted.companyId),
    unitsBefore: total,
    unitsAfter: await col.countDocuments({}),
  }, null, 2));
  process.exit(0);
} finally {
  await mc.close();
}
