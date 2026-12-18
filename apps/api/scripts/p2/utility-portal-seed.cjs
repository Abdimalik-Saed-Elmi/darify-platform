/*
 * #233 (P2-19) - THE UTILITY PORTAL'S ACTORS AND SETTINGS ROWS, which sukaan_b23_test does not have (it holds no
 * UTILITY_ADMIN). HARNESS ONLY. Put into a lane's scratch SOURCE COPY before the load, so both arms of the write comparator
 * hold the same rows with the same stamps, and into the core-writes observer's own work copy (observe.ts, set
 * "settings-b"). Never the shared fixture: the CLI refuses any address but a lane's own mongod.
 *
 * FOUR SERVICE PROVIDERS of the fixture's one Company, each with one UTILITY_ADMIN whose utilityCompanyIds holds the
 * provider already (so no request enters resolveUtilityContext's backfill write):
 *   ext    an outside provider (WASTE) with all four settings rows; its user may also act for `own`
 *   bare   an outside provider (WATER) with no settings row: a save makes it
 *   own    the Company's own service (ELECTRICITY) with its own e-mail, SMS and WhatsApp rows: the rows a
 *          "use the Company's settings" removes
 *   plain  the Company's own service (WATER) with no row: it reads the Company's
 *
 * EVERY CREDENTIAL IS MADE UP (fake-providers.cjs FAKE), encrypted under the harness's made-up key with a fixed IV.
 *
 *   M2_LANE_MONGO_URI=mongodb://127.0.0.1:278xx/?replicaSet=p202 node scripts/p2/utility-portal-seed.cjs      (from apps/api)
 */
"use strict";
const crypto = require("crypto");
const { MongoClient, ObjectId } = require("mongodb");
const { FAKE } = require("./fake-providers/fake-providers.cjs");

const AT = new Date("2026-11-01T09:00:00.000Z");
const id = (n) => new ObjectId(`665f000000000000002330${n}`);
const PORTAL = {
  ext: { company: id("a1"), user: id("b1"), name: "P2-19 Nadiif Waste", type: "WASTE", own: false, email: "portal.ext@settings-b.test" },
  bare: { company: id("a2"), user: id("b2"), name: "P2-19 Biyo Water", type: "WATER", own: false, email: "portal.bare@settings-b.test" },
  own: { company: id("a3"), user: id("b3"), name: "P2-19 Own Power", type: "ELECTRICITY", own: true, email: "portal.own@settings-b.test" },
  plain: { company: id("a4"), user: id("b4"), name: "P2-19 Own Water", type: "WATER", own: true, email: "portal.plain@settings-b.test" },
};

/** The layout of encryptSmsSecret and encryptIntegrationSecret (iv, tag, data; base64) with a fixed IV, so both arms hold the same bytes. */
function stored(plain) {
  const iv = Buffer.alloc(16, 7);
  const c = crypto.createCipheriv("aes-256-gcm", crypto.createHash("sha256").update(FAKE.cryptoKey, "utf8").digest(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString("base64");
}

async function seedUtilityPortal(db) {
  const admin = await db.collection("User").findOne({ email: "ahmed@gmail.com" });
  if (!admin || !admin.companyId) throw new Error("the copy has no admin to take the Company from");
  const stamps = { createdAt: AT, updatedAt: AT };
  for (const p of Object.values(PORTAL)) {
    const waste = p.type === "WASTE";
    await db.collection("UtilityCompany").insertOne({
      _id: p.company, name: p.name, type: p.type, email: `office@${p.type.toLowerCase()}.settings-b.test`, phone: "+252610000233", address: "Maka Al Mukarama", contactPerson: null,
      ratePerUnit: waste ? null : 0.5, fixedAmount: waste ? 5 : null, unitLabel: waste ? "fee" : p.type === "WATER" ? "m3" : "KW", paymentInstructions: null, assignedBuildingIds: [],
      isOwnCompanyUtility: p.own, buyingRate: null, supplierId: null, isActive: true, isDeleted: false, parentCompanyId: admin.companyId, ...stamps,
    });
    const ids = p === PORTAL.ext ? [PORTAL.ext.company, PORTAL.own.company] : [p.company];
    await db.collection("User").insertOne({ ...admin, _id: p.user, email: p.email, name: `${p.name} Admin`, phone: null, role: "UTILITY_ADMIN", utilityCompanyId: p.company, utilityCompanyIds: ids, isActive: true, isDeleted: false, ...stamps });
  }
  let n = 0;
  for (const [key, linkedPhone] of [["ext", "252610000231"], ["own", "252610000232"]]) {
    const utilityCompanyId = PORTAL[key].company;
    const row = (model, data) => db.collection(model).insertOne({ _id: id(`c${++n}`), utilityCompanyId, ...data, ...stamps });
    await row("UtilityCompanyIntegrationSettings", { emailAddress: "before@settings-b.test", emailPassword: null, smtpHost: `${key}.settings-b.test`, smtpPort: 587, smtpUsername: null, smtpUseTls: true, fromName: "Before", resendApiKeyEncrypted: stored(FAKE.resendKey), emailLastVerifiedAt: AT });
    await row("UtilityCompanySmsSettings", { username: `p2-19-${key}`, apiPasswordEncrypted: stored(FAKE.smsPassword), senderId: "P2-19", dlrWebhookSecret: null, lastVerifiedAt: AT });
    // webClientId is the session key in the application; here a fixed text, because the frozen judge cannot name an id inside a string.
    await row("UtilityCompanyWhatsAppSettings", { connectionMode: "web", enabled: true, phoneNumberId: null, businessAccountId: null, accessTokenEncrypted: null, webhookVerifyToken: null, webStatus: "ready", linkedPhone, linkedPushName: "Fake Phone", webClientId: `p2-19-${key}`, lastConnectedAt: AT, lastVerifiedAt: null });
  }
  await db.collection("UtilityCompanyPdfSettings").insertOne({
    _id: id("d1"), utilityCompanyId: PORTAL.ext.company, pdfBrandColor: "#2563eb", pdfAccentColor: "#7c3aed", pdfHeaderLogoUrl: null, pdfLogoWidth: 56, pdfLogoHeight: 56, pdfSubtitle: null, pdfShowSubtitle: true,
    pdfCompanyName: null, pdfContactPhone: null, pdfContactPhoneAlt: null, pdfContactEmail: null, pdfContactAddress: null, pdfWebsite: null, pdfTaxId: "P2-19-EXT", pdfFooterText: null, pdfBankDetails: null,
    pdfShowLogo: true, pdfShowQrCode: false, pdfShowBankDetails: false, pdfShowFooterContact: true, pdfShowTaxId: false, pdfShowWebsite: true, pdfShowPaidStamp: true, ...stamps,
  });
  return { utilityCompanies: 4, utilityAdmins: 4, settingsRows: n + 1 };
}

module.exports = { PORTAL, AT, stored, seedUtilityPortal };

if (require.main === module) {
  const uri = process.env.M2_LANE_MONGO_URI || "";
  if (!/^mongodb:\/\/127\.0\.0\.1:278[0-3]\d\//.test(uri)) throw new Error("M2_LANE_MONGO_URI is not a lane's own mongod (27800-27839)");
  (async () => {
    const client = await new MongoClient(uri).connect();
    try {
      console.log(`seeded ${JSON.stringify(await seedUtilityPortal(client.db("p202_src")))}`);
    } finally {
      await client.close();
    }
  })().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
