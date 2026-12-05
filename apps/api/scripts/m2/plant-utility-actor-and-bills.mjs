#!/usr/bin/env node
/*
 * TICKET 79 - THE UTILITY PORTAL'S PLANT: A REAL ACTOR AND BILLS THAT MAKE THE PERIOD FILTER
 * DECIDE SOMETHING.
 *
 * WHY IT EXISTS. lane-m2-utility-billing.ts carried a DECLARED REDUCTION: `sukaan_b23_test` holds
 * no user whose role is UTILITY_ADMIN and none carrying a `utilityCompanyId`, so
 * `resolveUtilityContext` refused every utility-portal request and what the lane compared was the
 * 403, on both sides. It also holds 0 UtilityBill and 0 UtilityCustomer rows, so the dashboard's
 * period filter had nothing to filter. GET /api/v1/utility/dashboard was therefore COVERED by two
 * refusals over two empty lists - and behind them `utilityBillPeriodWhere` held an inline
 * `{ billingPeriodStart: { isSet: false } }`, a MongoDB-ONLY operator that makes the PostgreSQL
 * client refuse the whole query. The route answered 500 there and no run had ever seen it.
 * The owner ruled on 5 December 2026 (RUN.md section 4) that a green comparison of two empty lists
 * is not proof of that route.
 *
 * IT WRITES THE LANE'S OWN SOURCE COPY ONLY - M2_LANE_MONGO_SRC_DB on M2_LANE_MONGO_URI - between
 * the retake's `source` and `pgdb` steps. It cannot reach `sukaan_b23_test`: no M2_SOURCE_*
 * variable is read here. fixture-lane.ts then carries the planted documents into BOTH compared
 * sides, like every other fixture row, so a difference between the two is a difference of the
 * engines and not of the data.
 *
 * WHAT IS PLANTED, and why each piece has to be there:
 *
 *   1. ONE User, role UTILITY_ADMIN, cloned from the fixture's own ADMIN row so every required
 *      column is a value the fixture already holds. `utilityCompanyId` points at ONE of the
 *      fixture's UtilityCompany rows and `utilityCompanyIds` HOLDS THAT SAME ID.
 *
 *      THE SECOND HALF OF THAT SENTENCE IS LOAD-BEARING AND IS ASSERTED BELOW.
 *      utility.helpers.ts resolveUtilityContext backfills `utilityCompanyIds` with a
 *      `prisma.user.update` WHEN the primary id is missing from the array - a WRITE on a GET. The
 *      retake's `drift` step proves the comparator's reads changed no database; an actor planted
 *      with an empty `utilityCompanyIds` would make the first dashboard request on each side write
 *      a row and fail that step. The plant is shaped so the backfill branch is never entered.
 *
 *      ONE provider is assigned, not all three, ON PURPOSE: the dashboard's `companies` read is
 *      `orderBy: [{ type: "asc" }, { name: "asc" }]`, an enum order and a text collation over the
 *      assigned set - exactly the declared-sort-semantics class of tickets 57/63/64. With one
 *      assigned provider that read has nothing to order, so this ticket proves the period filter
 *      and does not re-open a sort question that is held elsewhere.
 *
 *   2. ONE UtilityCustomer, because UtilityBill.utilityCustomerId is REQUIRED (not null).
 *      `tenantId` is left ABSENT so the planted bills belong to no Tenant and the two
 *      tenant/utility-bills routes keep comparing the empty answer they compare today.
 *
 *   3. SIX UtilityBill rows on the assigned provider, laid out so the period filter's THREE
 *      possible answers are all exercised and the wrong one is visible in the compared body:
 *
 *        b1  billingPeriodStart 2026-12-05      INSIDE the 2026-12 window  -> arm 1 matches
 *        b2  billingPeriodStart 2026-12-20      INSIDE                     -> arm 1 matches
 *        b3  billingPeriodStart 2026-11-10      OUTSIDE (issueDate inside) -> NEITHER arm matches
 *        b4  billingPeriodStart ABSENT          issueDate inside           -> arm 2 matches
 *        b5  billingPeriodStart ABSENT          issueDate outside          -> NEITHER arm matches
 *        b6  billingPeriodStart EXPLICIT null   issueDate inside           -> arm 2 matches
 *
 *      b4 AND b5 CARRY THE PRE-BACKFILL MISSING-FIELD SHAPE - the key absent, not null, the shape
 *      the legacy Mongoose writers left and the shape ticket 78's backfill will normalise. b6
 *      carries an EXPLICIT null beside it, so the fixture holds both states of the one field and
 *      the run tells them apart instead of assuming they behave alike: on MongoDB
 *      `{ billingPeriodStart: null }` compiles to `$eq: null` and matches b6 but NOT b4/b5, which
 *      is why the inline `isSet` arm was correct there; on PostgreSQL both are NULL.
 *
 *      So for the 2026-12 window the answer is FOUR bills (b1, b2, b4, b6) and for all-time SIX.
 *      A missing-field arm that silently matched nothing would make the dashboard count THREE on
 *      one engine and FOUR on the other - a figure in `aggregate.totalBills`, in each provider
 *      card's `stats`, and a row count in `recentBills`. The defect cannot hide in this fixture.
 *
 *      `createdAt` IS DISTINCT ON EVERY ROW. `recentBills` is `orderBy: { createdAt: "desc" },
 *      take: 10` - a paged read, and ticket 72's lesson is that a paged read with a tied key
 *      returns DIFFERENT ROWS IN THE SAME SLOT on the two engines. Distinct timestamps make it a
 *      TOTAL order, and six rows under a take of 10 means no planted row can be paged out of the
 *      compared body (the standing "a plant paged out proves nothing").
 *
 *      MONEY: every Float is a whole number or an exact binary fraction, so no figure here depends
 *      on a float round-trip. The amounts are the plant's own and are never transformed.
 *
 * THE _ids ARE FIXED, not fresh ObjectIds - ticket 69's measured lesson. compare-two-reports.mjs
 * compares every request's URL pair across two from-nothing builds, and a per-row route's URL
 * carries the row's id; with a fresh ObjectId each build the stability check has to be read as
 * prose instead of as an exit code. The 6b79 prefix sorts AFTER every fixture id (6afd59...).
 *
 * Usage: node scripts/m2/plant-utility-actor-and-bills.mjs
 * Exit:  0 planted and asserted; 1 the plant did not land; 2 could not answer.
 */
import { MongoClient, ObjectId } from "mongodb";

const cannot = (m) => { console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: m }, null, 2)); process.exit(2); };
const fail = (m) => { console.log(JSON.stringify({ verdict: "FAIL", reason: m }, null, 2)); process.exit(1); };

const uri = process.env.M2_LANE_MONGO_URI || cannot("M2_LANE_MONGO_URI unset");
const srcDb = process.env.M2_LANE_MONGO_SRC_DB || cannot("M2_LANE_MONGO_SRC_DB unset");

const ID = {
  user: "6b79000000000000000079a1",
  customer: "6b79000000000000000079a2",
  b1: "6b79000000000000000079b1",
  b2: "6b79000000000000000079b2",
  b3: "6b79000000000000000079b3",
  b4: "6b79000000000000000079b4",
  b5: "6b79000000000000000079b5",
  b6: "6b79000000000000000079b6",
};
const ACTOR_EMAIL = "t79-utility-admin@sukaan.invalid";
const CUSTOMER_HOUSE_NO = "T79-H1";
const D = (s) => new Date(s);

const mc = new MongoClient(uri, { directConnection: true });
await mc.connect();
try {
  const db = mc.db(srcDb);
  const Users = db.collection("User");
  const Companies = db.collection("UtilityCompany");
  const Customers = db.collection("UtilityCustomer");
  const Bills = db.collection("UtilityBill");
  const Units = db.collection("Unit");

  // ---- the declared premises this plant replaces, asserted and not assumed --------------------
  const billsBefore = await Bills.countDocuments({});
  const customersBefore = await Customers.countDocuments({});
  if (billsBefore !== 0) fail(`${srcDb}.UtilityBill already holds ${billsBefore} row(s); this plant runs once on a fresh copy`);
  if (customersBefore !== 0) fail(`${srcDb}.UtilityCustomer already holds ${customersBefore} row(s); this plant runs once on a fresh copy`);
  const utilityAdminsBefore = await Users.countDocuments({ role: "UTILITY_ADMIN" });
  if (utilityAdminsBefore !== 0) fail(`${srcDb}.User already holds ${utilityAdminsBefore} UTILITY_ADMIN row(s); the lane's declared reduction no longer holds and this plant would not be the only actor`);
  for (const [what, id] of Object.entries(ID)) {
    const coll = what === "user" ? Users : what === "customer" ? Customers : Bills;
    if ((await coll.countDocuments({ _id: new ObjectId(id) })) !== 0) fail(`a document with the planted _id ${id} (${what}) already exists in ${srcDb}`);
  }
  if ((await Users.countDocuments({ email: ACTOR_EMAIL })) !== 0) fail(`${srcDb}.User already holds ${ACTOR_EMAIL}`);

  // ---- the provider the actor is scoped to: the first ACTIVE, NOT DELETED one by _id ----------
  const provider = await Companies.find({ isDeleted: { $ne: true }, isActive: { $ne: false } }).sort({ _id: 1 }).limit(1).next();
  if (!provider) cannot(`${srcDb} holds no active UtilityCompany, so no actor can be scoped to one`);

  // ---- the actor: the fixture's own ADMIN row, cloned --------------------------------------
  const admin = await Users.find({ role: "ADMIN", isDeleted: { $ne: true } }).sort({ email: 1 }).limit(1).next();
  if (!admin) cannot(`${srcDb} holds no ADMIN user to clone the actor from`);
  if (String(admin.companyId) !== String(provider.parentCompanyId)) {
    cannot(
      `the clone source ADMIN's companyId ${String(admin.companyId)} is not the provider's parentCompanyId ` +
      `${String(provider.parentCompanyId)}; the dashboard reads countOccupiedUnits(ctx.parentCompanyId) and the ` +
      "actor must belong to the Company that owns the provider",
    );
  }
  const actor = {
    ...admin,
    _id: new ObjectId(ID.user),
    email: ACTOR_EMAIL,
    name: "T79 Utility Admin",
    role: "UTILITY_ADMIN",
    isActive: true,
    isDeleted: false,
    utilityCompanyId: provider._id,
    // LOAD-BEARING: the primary id is already in the array, so resolveUtilityContext's
    // `prisma.user.update` backfill is never entered and no GET writes a row.
    utilityCompanyIds: [provider._id],
  };
  await Users.insertOne(actor);
  const actorBack = await Users.findOne({ _id: new ObjectId(ID.user) });
  if (!actorBack) fail("THE PLANT DID NOT LAND: the actor cannot be read back");
  if (actorBack.role !== "UTILITY_ADMIN") fail("THE PLANT DID NOT LAND: the actor's role is not UTILITY_ADMIN");
  if (actorBack.isActive !== true || actorBack.isDeleted !== false) fail("THE PLANT DID NOT LAND: resolveUtilityContext requires isActive true and isDeleted false");
  if (String(actorBack.utilityCompanyId) !== String(provider._id)) fail("THE PLANT DID NOT LAND: the actor's utilityCompanyId is not the provider");
  const ids = (actorBack.utilityCompanyIds ?? []).map(String);
  if (!ids.includes(String(provider._id))) {
    fail(
      "THE PLANT DID NOT LAND: utilityCompanyIds does not contain utilityCompanyId, so the first dashboard " +
      "request on each side would ENTER resolveUtilityContext's prisma.user.update backfill and WRITE on a GET, " +
      "which the retake's drift step must then report as a changed database",
    );
  }
  if (ids.length !== 1) fail(`THE PLANT DID NOT LAND: the actor is assigned ${ids.length} provider(s); this plant assigns exactly one (see the header)`);
  if ((await Users.countDocuments({ role: "UTILITY_ADMIN" })) !== 1) fail("THE PLANT DID NOT LAND: the copy does not hold exactly one UTILITY_ADMIN");

  // ---- the customer UtilityBill.utilityCustomerId requires ------------------------------------
  const unit = await Units.find({ isDeleted: { $ne: true }, buildingId: { $exists: true } }).sort({ _id: 1 }).limit(1).next();
  if (!unit) cannot(`${srcDb} holds no Unit with a building to stamp the planted bills with`);
  const customer = {
    _id: new ObjectId(ID.customer),
    houseNo: CUSTOMER_HOUSE_NO,
    customerName: "T79 Planted Customer",
    area: "T79",
    isActive: true,
    isDeleted: false,
    createdAt: D("2026-10-01T00:00:00.000Z"),
    updatedAt: D("2026-10-01T00:00:00.000Z"),
    utilityCompanyId: provider._id,
    parentCompanyId: provider.parentCompanyId,
    unitId: unit._id,
    buildingId: unit.buildingId,
    // tenantId: ABSENT on purpose - the planted bills belong to no Tenant, so the two
    // tenant/utility-bills routes keep comparing the empty answer they compare today.
  };
  await Customers.insertOne(customer);
  if ((await Customers.countDocuments({})) !== 1) fail("THE PLANT DID NOT LAND: the copy does not hold exactly one UtilityCustomer");

  // ---- the six bills ---------------------------------------------------------------------------
  const base = {
    unitLabel: String(provider.unitLabel ?? "KW"),
    previousBalance: 0,
    isVoided: false,
    utilityCompanyId: provider._id,
    utilityCustomerId: customer._id,
    parentCompanyId: provider.parentCompanyId,
    unitId: unit._id,
    // tenantId / createdById: ABSENT on purpose (see the customer above).
  };
  // readings and money: whole numbers, so no figure depends on a float round-trip.
  const money = (prev, cur, rate) => ({
    previousReading: prev,
    currentReading: cur,
    unitsUsed: cur - prev,
    ratePerUnit: rate,
    usageCost: (cur - prev) * rate,
    totalAmount: (cur - prev) * rate,
  });
  const spec = [
    { key: "b1", num: "T79-0001", status: "DRAFT", period: ["2026-12-05T00:00:00.000Z", "2026-12-11T00:00:00.000Z"], issue: "2026-12-06T00:00:00.000Z", created: "2026-12-01T01:00:00.000Z", m: money(100, 150, 2), why: "billingPeriodStart INSIDE the 2026-12 window: the filter's first arm" },
    { key: "b2", num: "T79-0002", status: "SENT", period: ["2026-12-20T00:00:00.000Z", "2026-12-26T00:00:00.000Z"], issue: "2026-12-21T00:00:00.000Z", created: "2026-12-01T02:00:00.000Z", m: money(150, 180, 2), why: "billingPeriodStart INSIDE the window, a second row so the first arm is not proven by one" },
    { key: "b3", num: "T79-0003", status: "DRAFT", period: ["2026-11-10T00:00:00.000Z", "2026-11-16T00:00:00.000Z"], issue: "2026-12-10T00:00:00.000Z", created: "2026-12-01T03:00:00.000Z", m: money(180, 200, 2), why: "billingPeriodStart OUTSIDE the window with issueDate INSIDE: must be EXCLUDED, because the second arm requires the period to be unset. The row that proves the filter is not just issueDate." },
    { key: "b4", num: "T79-0004", status: "PAID", period: "ABSENT", issue: "2026-12-15T00:00:00.000Z", created: "2026-12-01T04:00:00.000Z", m: money(200, 240, 2), why: "THE PRE-BACKFILL MISSING-FIELD SHAPE: the billingPeriodStart KEY IS ABSENT, with issueDate inside the window. Matched on MongoDB only by the isSet arm; on PostgreSQL the column is NULL." },
    { key: "b5", num: "T79-0005", status: "PAID", period: "ABSENT", issue: "2026-10-15T00:00:00.000Z", created: "2026-12-01T05:00:00.000Z", m: money(240, 250, 2), why: "the missing-field shape with issueDate OUTSIDE the window: must be EXCLUDED, so the second arm is proven to be an AND and not a free pass" },
    { key: "b6", num: "T79-0006", status: "SENT", period: "NULL", issue: "2026-12-18T00:00:00.000Z", created: "2026-12-01T06:00:00.000Z", m: money(250, 300, 2), why: "an EXPLICIT null beside the absent ones, so the two states of the one field are told apart instead of assumed alike (ticket 78's premise, on live rows)" },
  ];
  const planted = [];
  for (const s of spec) {
    const doc = {
      _id: new ObjectId(ID[s.key]),
      billNumber: s.num,
      issueDate: D(s.issue),
      status: s.status,
      createdAt: D(s.created),
      updatedAt: D(s.created),
      ...base,
      ...s.m,
    };
    if (s.period === "NULL") {
      doc.billingPeriodStart = null;
      doc.billingPeriodEnd = null;
    } else if (s.period !== "ABSENT") {
      doc.billingPeriodStart = D(s.period[0]);
      doc.billingPeriodEnd = D(s.period[1]);
    }
    if (s.status === "PAID") {
      doc.paidAt = D(s.issue);
      doc.paidAmount = s.m.totalAmount;
      doc.paidMethod = "CASH";
    }
    await Bills.insertOne(doc);
    planted.push({ key: s.key, id: String(doc._id), billNumber: s.num, status: s.status, issueDate: doc.issueDate.toISOString(), billingPeriodStart: s.period === "ABSENT" ? "ABSENT (key not present)" : s.period === "NULL" ? "EXPLICIT null" : doc.billingPeriodStart.toISOString(), totalAmount: doc.totalAmount, createdAt: doc.createdAt.toISOString(), why: s.why });
  }

  // ---- the three states of billingPeriodStart, counted with the RAW DRIVER --------------------
  // $exists / $type tell ABSENT and explicit null apart; a Prisma read cannot, because it returns
  // null for both. This is the measurement the plant's whole point rests on.
  const absent = await Bills.countDocuments({ billingPeriodStart: { $exists: false } });
  const explicitNull = await Bills.countDocuments({ billingPeriodStart: { $type: "null" } });
  const dated = await Bills.countDocuments({ billingPeriodStart: { $type: "date" } });
  if (absent !== 2) fail(`THE PLANT DID NOT LAND: ${absent} bill(s) with the billingPeriodStart KEY ABSENT, expected 2`);
  if (explicitNull !== 1) fail(`THE PLANT DID NOT LAND: ${explicitNull} bill(s) with an EXPLICIT null billingPeriodStart, expected 1`);
  if (dated !== 3) fail(`THE PLANT DID NOT LAND: ${dated} bill(s) with a dated billingPeriodStart, expected 3`);
  for (const key of ["b4", "b5"]) {
    const back = await Bills.findOne({ _id: new ObjectId(ID[key]) });
    if ("billingPeriodStart" in back) fail(`THE PLANT DID NOT LAND: ${key} read back STILL CARRIES a billingPeriodStart key; the pre-backfill shape is the absence of the key`);
  }
  const b6 = await Bills.findOne({ _id: new ObjectId(ID.b6) });
  if (!("billingPeriodStart" in b6) || b6.billingPeriodStart !== null) fail("THE PLANT DID NOT LAND: b6 must carry an EXPLICIT null billingPeriodStart");
  if ((await Bills.countDocuments({})) !== 6) fail("THE PLANT DID NOT LAND: the copy does not hold exactly six UtilityBill rows");
  // MongoDB's own answer to the two arms, so the expected set is MEASURED and not reasoned:
  const from = D("2026-12-01T00:00:00.000Z"), to = D("2026-12-31T23:59:59.999Z");
  const armOne = await Bills.find({ billingPeriodStart: { $gte: from, $lte: to } }).project({ billNumber: 1 }).toArray();
  const armTwoIsSet = await Bills.find({ $and: [{ $or: [{ billingPeriodStart: null }, { billingPeriodStart: { $exists: false } }] }, { issueDate: { $gte: from, $lte: to } }] }).project({ billNumber: 1 }).toArray();
  const armTwoNullOnly = await Bills.find({ $and: [{ billingPeriodStart: { $eq: null, $type: "null" } }, { issueDate: { $gte: from, $lte: to } }] }).project({ billNumber: 1 }).toArray();
  const createdAts = planted.map((p) => p.createdAt);
  if (new Set(createdAts).size !== createdAts.length) fail("THE PLANT DID NOT LAND: two planted bills share a createdAt, so recentBills has no total order");

  console.log(JSON.stringify({
    verdict: "PASS",
    db: srcDb,
    provider: { id: String(provider._id), name: provider.name, type: provider.type, isOwnCompanyUtility: provider.isOwnCompanyUtility === true, parentCompanyId: String(provider.parentCompanyId) },
    actor: {
      plantedUserId: String(actor._id),
      email: ACTOR_EMAIL,
      role: "UTILITY_ADMIN",
      cloneSourceUserId: String(admin._id),
      cloneSourceEmail: String(admin.email),
      companyId: String(actorBack.companyId),
      utilityCompanyId: String(actorBack.utilityCompanyId),
      utilityCompanyIds: ids,
      backfillBranchEntered: false,
      backfillBranchEnteredWhy: "utilityCompanyIds already contains utilityCompanyId, so resolveUtilityContext never runs its prisma.user.update",
      utilityAdminsInCopy: 1,
    },
    customer: { plantedCustomerId: String(customer._id), houseNo: CUSTOMER_HOUSE_NO, unitId: String(unit._id), buildingId: String(unit.buildingId), tenantId: "ABSENT (key not present)" },
    bills: planted,
    billingPeriodStartStates: { absentKey: absent, explicitNull, dated, total: 6 },
    mongoOwnAnswerForTheWindow: {
      window: { from: from.toISOString(), to: to.toISOString() },
      armOne_periodInWindow: armOne.map((b) => b.billNumber).sort(),
      armTwo_withIsSet: armTwoIsSet.map((b) => b.billNumber).sort(),
      armTwo_explicitNullOnly: armTwoNullOnly.map((b) => b.billNumber).sort(),
      note: "armTwo_withIsSet holds the two ABSENT-key rows whose issueDate is in the window plus the explicit-null one; armTwo_explicitNullOnly holds ONLY the explicit null. The difference between those two lists IS the defect class ticket 78 names, measured on these rows.",
      expectedBillsInWindow: [...new Set([...armOne, ...armTwoIsSet].map((b) => b.billNumber))].sort(),
    },
    usersAfter: await Users.countDocuments({}),
  }, null, 2));
  process.exit(0);
} finally {
  await mc.close();
}
