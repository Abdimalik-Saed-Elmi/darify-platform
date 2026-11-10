/**
 * Guide extras (Brief 13, Features Guide v4): the few things the three-line seed leaves thin, added so
 * the screens the guide photographs read like a real Mogadishu business. Run it ONCE, right after
 * `npm run demo:reset` and before `npm run demo:walkthrough`:
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/demo/guide-extras.ts
 *
 * It needs the demo's own database (the one demo:reset built) to be running; the API need not be.
 * It goes through the same Module services as the seed, never around them. It adds:
 *
 *   1. Association: two more owners pay part of last month's levy (the payments list then shows three
 *      receipts, and arrears fall to realistic, unequal amounts).
 *   2. Real Estate: three more beach plots on Jazeera Road, each owned by a seller with a login:
 *        Plot 16  listed at $62,000                                  (a listing, no offer yet)
 *        Plot 17  listed at $74,500, an offer of $70,000 recorded    (a deal in Offer)
 *        Plot 18  listed at $95,000, an offer of $91,000 accepted
 *                 with a $5,000 deposit taken                         (a deal in Reservation)
 *      Plots 14 and 14A (seed) give Sold, and Under offer with a hold; 15 and 15A stay for the walkthrough.
 *   3. Messages: a log of rent reminders already sent (delivered, and one failed), so the message log
 *      is not empty.
 *
 * Every name, number and place is invented. Nothing here touches src/.
 */
import fs from "fs";
import { applyDemoEnv, DEMO_REFS_FILE, type DemoRefs } from "./env";

applyDemoEnv("seed");

const log = (m: string) => console.log(m);
const money = (minor: number) => `$${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

type Party = { name: string; nationalId: string; email?: string };
const NEW_PLOTS: Array<{
  unitNumber: string;
  seller: Party & { email: string; acquired: string };
  buyer: Party | null;
  asking: number;
  offer: number | null;
  deposit: number | null;
}> = [
  { unitNumber: "Plot 16", seller: { name: "Cabdullaahi Maxamed Ismaaciil", nationalId: "SOM-ID-4471-2093", email: "cabdullaahi.seller@hamarhomes.test", acquired: "2016-02-14" }, buyer: null, asking: 6_200_000, offer: null, deposit: null },
  { unitNumber: "Plot 17", seller: { name: "Saynab Cali Cabdi", nationalId: "SOM-ID-5582-1740", email: "saynab.seller@hamarhomes.test", acquired: "2014-08-03" }, buyer: { name: "Mukhtaar Xasan Jaamac", nationalId: "SOM-ID-3318-9061" }, asking: 7_450_000, offer: 7_000_000, deposit: null },
  { unitNumber: "Plot 18", seller: { name: "Xaawo Faarax Dheere", nationalId: "SOM-ID-9027-3318", email: "xaawo.seller@hamarhomes.test", acquired: "2019-05-21" }, buyer: { name: "Bilaal Maxamuud Nuur", nationalId: "SOM-ID-2204-7715" }, asking: 9_500_000, offer: 9_100_000, deposit: 500_000 },
];

/** Rent reminders already sent: tenant, first name, rent, due day, status. Numbers are invented (+252 61 000 xxxx). */
const REMINDERS = [
  { to: "+252610000101", who: "Asha", unit: "Hodan Towers 201", rent: 450, status: "DELIVERED", daysAgo: 1 },
  { to: "+252610000102", who: "Yusuf", unit: "Hodan Towers 102", rent: 420, status: "DELIVERED", daysAgo: 1 },
  { to: "+252610000103", who: "Hawa", unit: "Bakara Plaza G02", rent: 650, status: "DELIVERED", daysAgo: 1 },
  { to: "+252610000104", who: "Abdikadir", unit: "Bakara Plaza G04", rent: 600, status: "FAILED", daysAgo: 1 },
  { to: "+252610000105", who: "Ifrah", unit: "Bakara Plaza 201", rent: 380, status: "DELIVERED", daysAgo: 3 },
  { to: "+252610000106", who: "Guled", unit: "Hodan Towers 403", rent: 480, status: "DELIVERED", daysAgo: 3 },
  { to: "+252610000107", who: "Najma", unit: "Hodan Towers 204", rent: 440, status: "DELIVERED", daysAgo: 6 },
  { to: "+252610000108", who: "Said", unit: "Bakara Plaza 103", rent: 390, status: "DELIVERED", daysAgo: 6 },
] as const;

async function main() {
  if (!fs.existsSync(DEMO_REFS_FILE)) throw new Error(`no ${DEMO_REFS_FILE}: run \`npm run demo:reset\` first`);
  const refs = JSON.parse(fs.readFileSync(DEMO_REFS_FILE, "utf8")) as DemoRefs;
  const { decideDemoSeedRun } = await import("../../src/prisma/demo-seed-guard");
  const { demoDatabaseUrl } = await import("./env");
  const decision = decideDemoSeedRun({ databaseUrl: demoDatabaseUrl(), productionUrl: undefined, confirmed: true, allowRemote: false });
  if (!decision.ok) throw new Error(`refused: ${decision.reason}`);

  const { registerBooksModulePorts } = await import("../../src/routes/books-module-ports");
  registerBooksModulePorts();
  const prisma = (await import("../../src/lib/prisma")).default as any;
  const bcrypt = (await import("bcryptjs")).default;
  const { DEMO_ADMIN_EMAIL, DEMO_PASSWORD, DEMO_PHONE } = await import("../../src/prisma/demo-company");
  const { createPerson, ensureOwnerPerson, updatePersonIdentity } = await import("@/areas/core/person.service");
  const { createOwnershipRecord } = await import("@/services/ownership-creation.service");
  const { recordLevyPaymentNow } = await import("@/areas/assoc/levy-payments.service");
  const { getAssocOwnerStatement } = await import("@/areas/assoc/owner-statement.service");
  const { attachInventoryItem } = await import("@/areas/sales/inventory-item.service");
  const { createListing } = await import("@/areas/sales/listing.service");
  const { openOffer, reserve } = await import("@/areas/sales/deal.service");

  const C = refs.companyId;
  const admin = await prisma.user.findFirstOrThrow({ where: { email: DEMO_ADMIN_EMAIL, companyId: C }, select: { id: true } });
  const A: string = admin.id;
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const last = day(refs.months.last);
  const lastEnd = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 0, 23, 59, 59, 999));

  try {
    // ------------------------------------------------------------ 1. two more owners pay part of last month's levy
    const assocId = refs.association.id;
    const waberi = await prisma.building.findFirstOrThrow({ where: { companyId: C, code: "WH" }, select: { id: true } });
    const flats = await prisma.unit.findMany({ where: { companyId: C, isDeleted: false, buildingId: waberi.id }, select: { id: true } });
    const owned = await prisma.ownership.findMany({
      where: { companyId: C, unitId: { in: flats.map((f: { id: string }) => f.id) }, isActive: true, isDeleted: false },
      select: { personId: true, owner: { select: { name: true } } },
    });
    const others = [...new Map(owned.filter((o: any) => o.personId && o.personId !== refs.association.payingOwnerPersonId).map((o: any) => [o.personId, o.owner.name])).entries()] as Array<[string, string]>;
    const bank = await prisma.paymentMethod.findFirstOrThrow({ where: { companyId: C, name: "Bank transfer" }, select: { id: true } });
    const cash = (await prisma.paymentMethod.findFirst({ where: { companyId: C, name: "Cash" }, select: { id: true } })) ?? bank;
    const plan = [
      { method: bank.id, share: 0.6, dayOfMonth: 14, note: "Bank transfer, Salaam Bank" },
      { method: cash.id, share: 0.35, dayOfMonth: 17, note: "Cash paid at the office" },
    ];
    for (let i = 0; i < Math.min(plan.length, others.length); i++) {
      const [personId, name] = others[i];
      const st = await getAssocOwnerStatement({ companyId: C, associationId: assocId, personId, from: last, to: lastEnd }, prisma);
      const owed = st.arrears.totalMinor as number;
      if (owed <= 0) continue;
      const amount = Math.round((owed * plan[i].share) / 100) * 100; // whole dollars
      const r = await recordLevyPaymentNow({
        companyId: C, associationId: assocId, personId, amountMinor: amount,
        paidAt: new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), plan[i].dayOfMonth, 9)),
        paymentMethodId: plan[i].method, notes: plan[i].note, recordedById: A,
      });
      log(`Levy payment: ${name} paid ${money(amount)} of ${money(owed)}, receipt ${r.payment.receiptNumber}`);
    }

    // ------------------------------------------------------------ 2. three more plots for sale
    const property = await prisma.property.findFirstOrThrow({ where: { companyId: C, name: "Jazeera Beach Plots" }, select: { id: true } });
    const salaam = await prisma.account.findFirstOrThrow({ where: { companyId: C, code: "SALAAM" }, select: { id: true } });
    for (const p of NEW_PLOTS) {
      const unit = await prisma.unit.create({ data: { companyId: C, propertyId: property.id, unitNumber: p.unitNumber, floorNumber: 0, unitType: "PLOT" }, select: { id: true } });
      const u = await prisma.user.create({
        data: { email: p.seller.email, password: passwordHash, name: p.seller.name, role: "PROPERTY_OWNER", phone: DEMO_PHONE, companyId: C, isActive: true },
        select: { id: true },
      });
      const sellerPerson = (await ensureOwnerPerson(prisma, u.id))!;
      await updatePersonIdentity(prisma, sellerPerson, { idType: "NATIONAL_ID", nationalId: p.seller.nationalId });
      await prisma.$transaction((tx: any) => createOwnershipRecord({ unitId: unit.id, companyId: C, ownerId: u.id, startDate: day(p.seller.acquired), isActive: true }, tx));
      await attachInventoryItem(prisma, { companyId: C, unitId: unit.id, effectiveFrom: last, byUserId: A });
      const listing = await createListing(prisma, { companyId: C, unitId: unit.id, askingPriceMinor: p.asking, currency: "USD", state: "LISTED", byUserId: A });
      let line = `${p.unitNumber}: listed at ${money(p.asking)}`;
      if (p.buyer && p.offer) {
        const buyerPerson = await createPerson(prisma, { companyId: C, origin: "RECORDED", identity: { name: p.buyer.name, phone: DEMO_PHONE, idType: "NATIONAL_ID", nationalId: p.buyer.nationalId } });
        const deal = await openOffer({ companyId: C, byUserId: A, listingId: listing.id, buyerPersonId: buyerPerson, offerPriceMinor: p.offer });
        line += `, ${p.buyer.name} offered ${money(p.offer)}`;
        if (p.deposit) {
          await reserve({ companyId: C, byUserId: A, dealId: deal.id, depositMinor: p.deposit, moneyAccountId: salaam.id, paymentMethodId: bank.id });
          line += `, deposit ${money(p.deposit)} taken (Reservation)`;
        }
      }
      log(line);
    }

    // ------------------------------------------------------------ 3. the message log
    const batch = await prisma.smsBatch.create({
      data: {
        companyId: C, createdById: A, recipientScope: "ALL_TENANTS", recipientCount: REMINDERS.length, senderIdSnapshot: "HAMARHOMES",
        messageBody: "Reminder: November rent is due on the 5th. Pay by EVC Plus, eDahab or Salaam Bank. Hamar Homes.",
      },
      select: { id: true },
    });
    for (const r of REMINDERS) {
      const at = new Date(Date.now() - r.daysAgo * 86_400_000);
      await prisma.smsMessage.create({
        data: {
          companyId: C, createdById: A, batchId: batch.id, toPhone: r.to, senderId: "HAMARHOMES", source: "BULK",
          body: `Dear ${r.who}, your rent of $${r.rent} for ${r.unit} is due on the 5th. Please pay by EVC Plus, eDahab or Salaam Bank. Thank you, Hamar Homes.`,
          status: r.status, sentAt: at, createdAt: at,
          ...(r.status === "DELIVERED" ? { deliveredAt: new Date(at.getTime() + 20_000) } : { failureReason: "Number not reachable" }),
        },
      });
    }
    log(`Messages: ${REMINDERS.length} rent reminders on the log (${REMINDERS.filter((r) => r.status === "FAILED").length} failed)`);
    log("Guide extras done.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("\nGuide extras failed:", err);
  process.exit(1);
});
