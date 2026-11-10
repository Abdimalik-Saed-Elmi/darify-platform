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
 *        Plot 19  a complete title chain, an offer of $55,000 accepted, a $4,000 deposit, the sale CLOSED and
 *                 NOT yet handed over, no hold: "Hand over unit" can be clicked on screen on it without
 *                 touching the Plot 14A hold (a closed sale needs a title chain, and no screen creates one)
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

/** A small, valid-enough PDF so the paper is a real file on disk (the same as the seed's). */
function paper(name: string, text: string): Express.Multer.File {
  const buffer = Buffer.from(`%PDF-1.4\n% Sukaan demo paper (invented): ${text}\n%%EOF\n`, "utf8");
  return { fieldname: "file", originalname: name, encoding: "7bit", mimetype: "application/pdf", size: buffer.length, buffer, destination: "", filename: "", path: "", stream: undefined as never };
}

/** Plot 19: far (more than 15 m) from every other plot, with its own plot number, parcel and address, so no double-sale check matches it. */
const PLOT_19 = {
  unitNumber: "Plot 19",
  plotNumber: "JZ-19",
  parcelNumber: "BND/JZ/0019",
  description: "Plot 19, Jazeera Road, block 4, beach side",
  latitude: 2.0236,
  longitude: 45.2791,
  address: { line: "Plot 19, Jazeera Road", street: "Jazeera Road", locality: "Jazeera, Wadajir" },
  prior: { name: "Maxamed Cabdi Warsame", nationalId: "SOM-ID-3302-5518", from: "2007-09-12", to: "2014-11-03" },
  seller: { name: "Ismaaciil Cumar Hiiraan", nationalId: "SOM-ID-6149-2207", email: "ismaaciil.seller@hamarhomes.test", acquired: "2014-11-03" },
  buyer: { name: "Sucaad Maxamed Cabdullaahi", nationalId: "SOM-ID-7720-3841", email: "sucaad.buyer@hamarhomes.test" },
  witnesses: [
    { name: "Sheekh Cabdiqaadir Xuseen Nuur", nationalId: "SOM-ID-2285-6094" },
    { name: "Raxma Cali Dalmar", nationalId: "SOM-ID-4417-1903" },
  ],
  asking: 5_800_000,
  offer: 5_500_000,
  deposit: 400_000,
} as const;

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
  const { openOffer, reserve, startClosing, close } = await import("@/areas/sales/deal.service");
  const { addTitleEvidence, addTitleLink, createTitleChain, loadTitleChainView, titleChainCompleteness } = await import("@/areas/sales/title/title-chain.service");
  const { uploadFile } = await import("@/lib/digitalocean-spaces");
  const { DOCUMENT_PRIVATE, recordDocument } = await import("@/areas/core/document/document.service");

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

    // ------------------------------------------------------------ 2b. Plot 19: a closed sale, ready to hand over
    {
      const P = PLOT_19;
      const unit = await prisma.unit.create({ data: { companyId: C, propertyId: property.id, unitNumber: P.unitNumber, floorNumber: 0, unitType: "PLOT" }, select: { id: true } });
      /** An owner login with its Person and identity number: the handover's temporary gate needs the buyer to have one. */
      const login = async (x: { name: string; nationalId: string; email: string }) => {
        const u = await prisma.user.create({ data: { email: x.email, password: passwordHash, name: x.name, role: "PROPERTY_OWNER", phone: DEMO_PHONE, companyId: C, isActive: true }, select: { id: true } });
        const personId = (await ensureOwnerPerson(prisma, u.id))!;
        await updatePersonIdentity(prisma, personId, { idType: "NATIONAL_ID", nationalId: x.nationalId });
        return { userId: u.id as string, personId: personId as string };
      };
      const seller = await login(P.seller);
      const buyer = await login(P.buyer);
      await prisma.$transaction((tx: any) => createOwnershipRecord({ unitId: unit.id, companyId: C, ownerId: seller.userId, startDate: day(P.seller.acquired), isActive: true }, tx));
      const storePaper = async (kind: string, name: string, text: string) => {
        const file = paper(name, text);
        const r = await uploadFile(file, C, kind === "WITNESS" ? "IDENTITY_CARD" : "OTHER", { name, description: `Title evidence (${kind})`, uploadedBy: A, context: "unit", companyId: C, visibility: "private" });
        if (!r.success || !r.document) throw new Error(`upload failed: ${r.error}`);
        const doc = await recordDocument(prisma, {
          companyId: C, uploadedById: A, name, fileName: name, description: `Title evidence (${kind})`, type: `TITLE_${kind}`,
          url: r.document.fileUrl, fileSize: file.size, fileType: file.mimetype, unitId: unit.id, visibility: DOCUMENT_PRIVATE,
        });
        return doc.id as string;
      };
      const person = (x: { name: string; nationalId: string }) => createPerson(prisma, { companyId: C, origin: "RECORDED", identity: { name: x.name, phone: DEMO_PHONE, idType: "NATIONAL_ID", nationalId: x.nationalId } });
      const chain = await createTitleChain(prisma, {
        companyId: C, unitId: unit.id, plotNumber: P.plotNumber, parcelNumber: P.parcelNumber, plotDescription: P.description,
        latitude: P.latitude, longitude: P.longitude, coordinateAccuracyM: 5, coordinateDecimals: 4,
        address: { line: P.address.line, street: P.address.street, locality: P.address.locality, city: "Mogadishu", state: "Banadir", country: "Somalia" },
        byUserId: A,
      });
      await addTitleLink(prisma, { companyId: C, titleChainId: chain.id, owner: { personId: await person(P.prior) }, acquiredOn: day(P.prior.from), relinquishedOn: day(P.prior.to), acquiredBy: "ALLOCATION", byUserId: A });
      const sellerLink = await addTitleLink(prisma, { companyId: C, titleChainId: chain.id, owner: { personId: seller.personId }, acquiredOn: day(P.seller.acquired), acquiredBy: "PURCHASE", byUserId: A });
      const ev = (kind: string, extra: Record<string, unknown>) => addTitleEvidence(prisma, { companyId: C, titleChainId: chain.id, kind: kind as never, byUserId: A, ...extra });
      const acq = day(P.seller.acquired);
      await ev("SALE_DEED", { titleLinkId: sellerLink.id, issuedOn: acq, reference: `Deed ${P.parcelNumber}/${P.seller.acquired.slice(0, 4)}`, documentId: await storePaper("SALE_DEED", `sale-deed-${P.plotNumber}.pdf`, `sale deed, ${P.prior.name} to ${P.seller.name}, ${P.seller.acquired}`) });
      for (const w of P.witnesses) {
        await ev("WITNESS", { titleLinkId: sellerLink.id, person: { personId: await person(w) }, documentId: await storePaper("WITNESS", `witness-id-${w.nationalId}.pdf`, "identity card of a witness") });
      }
      await ev("ELDERS_APPROVAL", { titleLinkId: sellerLink.id, issuedOn: acq, issuer: "Jazeera elders' council", documentId: await storePaper("ELDERS_APPROVAL", `elders-approval-${P.plotNumber}.pdf`, "elders' approval of the transfer") });
      await ev("MUNICIPAL_APPROVAL", { titleLinkId: sellerLink.id, issuedOn: acq, issuer: "Wadajir district office", documentId: await storePaper("MUNICIPAL_APPROVAL", `municipal-approval-${P.plotNumber}.pdf`, "district approval of the transfer") });
      await ev("TAX_RECEIPT", { issuedOn: last, issuer: "Banadir regional administration", reference: `PT-${P.parcelNumber}`, documentId: await storePaper("TAX_RECEIPT", `tax-receipt-${P.plotNumber}.pdf`, "property tax receipt") });
      await ev("COORDINATE_SURVEY", { issuedOn: last, issuer: "Licensed surveyor", note: `${P.latitude}, ${P.longitude} to 4 decimals, accuracy 5 m`, documentId: await storePaper("COORDINATE_SURVEY", `survey-${P.plotNumber}.pdf`, "coordinate survey") });
      const score = titleChainCompleteness(await loadTitleChainView(prisma, { companyId: C, unitId: unit.id }));

      await attachInventoryItem(prisma, { companyId: C, unitId: unit.id, effectiveFrom: last, byUserId: A });
      const listing = await createListing(prisma, { companyId: C, unitId: unit.id, askingPriceMinor: P.asking, currency: "USD", state: "LISTED", byUserId: A });
      const deal = await openOffer({ companyId: C, byUserId: A, listingId: listing.id, buyerPersonId: buyer.personId, offerPriceMinor: P.offer });
      await reserve({ companyId: C, byUserId: A, dealId: deal.id, depositMinor: P.deposit, moneyAccountId: salaam.id, paymentMethodId: bank.id });
      await startClosing({ companyId: C, byUserId: A, dealId: deal.id });
      const result = await close({ companyId: C, byUserId: A, dealId: deal.id });
      if (!result.closed) throw new Error(`Plot 19's sale was refused: ${result.reason}`);
      log(`${P.unitNumber}: title chain ${score.score}/100, listed at ${money(P.asking)}, ${P.buyer.name} offered ${money(P.offer)}, deposit ${money(P.deposit)}, CLOSED, not handed over (Hand over unit is open on screen)`);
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
