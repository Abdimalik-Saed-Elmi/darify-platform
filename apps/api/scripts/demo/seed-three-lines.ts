/**
 * The three-line demo seed (Brief 11 section 9). Everything goes through the Module services, so the
 * demo exercises the real rules:
 *
 *   1. Property Management: the existing Hamar Homes seed (src/prisma/demo-company.ts), untouched:
 *      three Buildings, forty-two Units, Owners, Tenants, Leases, three months of rent runs, payments,
 *      Owner Ledgers and Owner Invoices. This is the golden master's own seed path; it is called, not
 *      changed.
 *   2. Platform: a platform-staff login, and Entitlements for Association Management and Real Estate
 *      on the Company (through the Entitlement service, with reasons and change log).
 *   3. A second Company admin who never touches a deal, so a double-sale hold has someone who may
 *      clear it (nobody clears their own hold).
 *   4. Association Management: an Owners' Association on Waberi Heights, whose twelve flats belong to
 *      three different Owners: quotas by flat size, a budget for last month, a levy run, a part
 *      payment, an owner statement and the three-way reconciliation.
 *   5. Real Estate: a Property of beach plots. Plot 14: a title chain with well-evidenced history,
 *      a listing, an offer, a deposit, a closing, and the handover into Property Management. Then
 *      Plot 14A: a second record claiming the same land, its own well-evidenced chain, and a second
 *      sale whose close is refused with a double-sale hold (same plot, same place, same address).
 *      Plots 15 and 15A are prepared (owners with logins, buyers with logins) for the scripted
 *      walkthrough, which does the same two stories over the HTTP API.
 *
 * Every name, number, document and place is invented. Every login has the password 12345678.
 */
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { DEMO_ADMIN_EMAIL, DEMO_PASSWORD, DEMO_PHONE, seedDemoCompany, type DemoClient } from "../../src/prisma/demo-company";
import { setEntitlement } from "@/areas/platform/entitlements/entitlement.service";
import { createPerson, ensureOwnerPerson, findPersonIdByLogin, updatePersonIdentity } from "@/areas/core/person.service";
import { createOwnershipRecord } from "@/services/ownership-creation.service";
import { createAssociation } from "@/areas/assoc/association.service";
import { createAssocBudget, runLevyRun } from "@/areas/assoc/levy-run.service";
import { recordLevyPaymentNow } from "@/areas/assoc/levy-payments.service";
import { getAssocOwnerStatement } from "@/areas/assoc/owner-statement.service";
import { runAssocReconciliation } from "@/areas/assoc/reconciliation.service";
import { attachInventoryItem } from "@/areas/sales/inventory-item.service";
import { createListing } from "@/areas/sales/listing.service";
import { close, openOffer, reserve, startClosing } from "@/areas/sales/deal.service";
import { addTitleEvidence, addTitleLink, createTitleChain, loadTitleChainView, titleChainCompleteness } from "@/areas/sales/title/title-chain.service";
import { uploadFile } from "@/lib/digitalocean-spaces";
import { DOCUMENT_PRIVATE, recordDocument } from "@/areas/core/document/document.service";
import { handOverUnit } from "@/areas/core/unit-handover";
import { UNIT_HANDOVER_PORTS } from "@/routes/admin/unit/UnitHandover.Routes";
import type { DemoRefs } from "./env";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

type Db = Prisma.TransactionClient;

export const SECOND_ADMIN_EMAIL = "yusuf.admin@hamarhomes.test";
export const PLATFORM_STAFF_EMAIL = "platform.staff@sukaan.test";
export const ASSOCIATION_NAME = "Waberi Heights Owners' Association";

const money = (minor: number) => `$${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number, h = 9) => new Date(Date.UTC(y, m, d, h, 0, 0));
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

// ------------------------------------------------------------------ plots

type Party = { name: string; nationalId: string; email?: string };
type PlotSpec = {
  unitNumber: string;
  plotNumber: string;
  parcelNumber: string;
  description: string;
  latitude: number;
  longitude: number;
  address: { line: string; street: string; locality: string };
  prior: Party & { from: string; to: string };
  seller: Party & { email: string; acquired: string };
  buyer: Party & { email: string };
  witnesses: [Party, Party];
};

/** Jazeera beach, south-west of Mogadishu. Four readings to 4 decimals; A/B 11 m apart, C/D 11 m apart, A to C about 180 m. */
const PLOTS: Record<"A" | "B" | "C" | "D", PlotSpec> = {
  A: {
    unitNumber: "Plot 14",
    plotNumber: "JZ-14",
    parcelNumber: "BND/JZ/0014",
    description: "Plot 14, Jazeera Road, block 3, beach side",
    latitude: 2.0193,
    longitude: 45.2748,
    address: { line: "Plot 14, Jazeera Road", street: "Jazeera Road", locality: "Jazeera, Wadajir" },
    prior: { name: "Cali Maxamed Nuur", nationalId: "SOM-ID-2210-4471", from: "2009-03-10", to: "2017-06-20" },
    seller: { name: "Warsame Dahir Guled", nationalId: "SOM-ID-5531-0918", email: "warsame.seller@hamarhomes.test", acquired: "2017-06-20" },
    buyer: { name: "Faadumo Cabdi Xasan", nationalId: "SOM-ID-8812-3306", email: "faadumo.buyer@hamarhomes.test" },
    witnesses: [
      { name: "Sheekh Xuseen Cumar Jaamac", nationalId: "SOM-ID-1104-7720" },
      { name: "Xaliimo Maxamuud Cali", nationalId: "SOM-ID-3390-1155" },
    ],
  },
  B: {
    unitNumber: "Plot 14A",
    plotNumber: "JZ-14",
    parcelNumber: "BND/JZ/0014",
    description: "Plot 14, Jazeera Road, block 3, beach side",
    latitude: 2.0194,
    longitude: 45.2748,
    address: { line: "Plot 14, Jazeera Road", street: "Jazeera Road", locality: "Jazeera, Wadajir" },
    prior: { name: "Axmed Warsame Guuleed", nationalId: "SOM-ID-6620-0041", from: "2011-01-15", to: "2016-09-01" },
    seller: { name: "Geedi Faarax Jaamac", nationalId: "SOM-ID-7745-2290", email: "geedi.seller@hamarhomes.test", acquired: "2016-09-01" },
    buyer: { name: "Hodan Cumar Shire", nationalId: "SOM-ID-9031-6618", email: "hodan.buyer@hamarhomes.test" },
    witnesses: [
      { name: "Maxamed Siciid Barre", nationalId: "SOM-ID-4412-8803" },
      { name: "Sahra Yuusuf Cilmi", nationalId: "SOM-ID-2208-5519" },
    ],
  },
  C: {
    unitNumber: "Plot 15",
    plotNumber: "JZ-15",
    parcelNumber: "BND/JZ/0015",
    description: "Plot 15, Jazeera Road, block 3, second row",
    latitude: 2.0209,
    longitude: 45.2751,
    address: { line: "Plot 15, Jazeera Road", street: "Jazeera Road", locality: "Jazeera, Wadajir" },
    prior: { name: "Nuur Cabdulle Xirsi", nationalId: "SOM-ID-5109-3384", from: "2008-11-02", to: "2015-04-18" },
    seller: { name: "Ayaan Maxamed Diiriye", nationalId: "SOM-ID-6673-9021", email: "ayaan.seller@hamarhomes.test", acquired: "2015-04-18" },
    buyer: { name: "Cabdiraxmaan Jaamac Cumar", nationalId: "SOM-ID-3357-1102", email: "cabdiraxmaan.buyer@hamarhomes.test" },
    witnesses: [
      { name: "Ibraahim Cali Warsame", nationalId: "SOM-ID-8801-2246" },
      { name: "Faadumo Xasan Geedi", nationalId: "SOM-ID-1930-7708" },
    ],
  },
  D: {
    unitNumber: "Plot 15A",
    plotNumber: "JZ-15",
    parcelNumber: "BND/JZ/0015",
    description: "Plot 15, Jazeera Road, block 3, second row",
    latitude: 2.021,
    longitude: 45.2751,
    address: { line: "Plot 15, Jazeera Road", street: "Jazeera Road", locality: "Jazeera, Wadajir" },
    prior: { name: "Liibaan Cumar Faarax", nationalId: "SOM-ID-7281-4460", from: "2010-05-20", to: "2018-02-11" },
    seller: { name: "Maryan Axmed Hiiraan", nationalId: "SOM-ID-5540-8812", email: "maryan.seller@hamarhomes.test", acquired: "2018-02-11" },
    buyer: { name: "Khadar Yuusuf Nuur", nationalId: "SOM-ID-2096-3375", email: "khadar.buyer@hamarhomes.test" },
    witnesses: [
      { name: "Saciid Maxamed Guhaad", nationalId: "SOM-ID-6617-0094" },
      { name: "Hibo Cali Jaamac", nationalId: "SOM-ID-4482-7731" },
    ],
  },
};

/** The quotas of Waberi Heights by flat size, in basis points: four of each size, summing to 10,000. */
const QUOTA_BY_TYPE: Record<string, number> = { "2+1": 700, "3+1": 850, "4+1": 950 };
const WABERI_UNITS = ["101", "102", "103", "104", "201", "202", "203", "204", "301", "302", "303", "304"];

/** A small, valid-enough PDF so the demo's papers are real files on disk, not placeholders. */
function paper(name: string, text: string): Express.Multer.File {
  const buffer = Buffer.from(`%PDF-1.4\n% Sukaan demo paper (invented): ${text}\n%%EOF\n`, "utf8");
  return {
    fieldname: "file",
    originalname: name,
    encoding: "7bit",
    mimetype: "application/pdf",
    size: buffer.length,
    buffer,
    destination: "",
    filename: "",
    path: "",
    stream: undefined as never,
  };
}

export type SeedLog = (message: string) => void;

export async function seedThreeLines(options: { client: DemoClient; log?: SeedLog; today?: Date }): Promise<{ refs: DemoRefs; lines: string[] }> {
  registerBooksModulePorts(); // same composition root src/index.ts uses (P2-1)
  const db = options.client as unknown as Db & DemoClient;
  const log = options.log ?? (() => {});
  const today = options.today ?? new Date();
  const lines: string[] = [];
  const note = (s: string) => {
    lines.push(s);
    log(s);
  };

  // ---------------------------------------------------------------- 1. Property Management
  log("Property Management: seeding Hamar Homes through its services (about a minute)");
  const pm = await seedDemoCompany({ client: options.client, today, log: (m) => log(`  ${m}`) });
  const C = pm.companyId;
  const admin = await db.user.findFirstOrThrow({ where: { email: DEMO_ADMIN_EMAIL, companyId: C }, select: { id: true, name: true } });
  const A = admin.id;
  note(`Property Management: Hamar Homes, books from ${pm.booksStartDate}, history ${pm.months.join(", ")}`);

  // The seed's calendar: month 1 is the Books Start month, 3 the last month of history, 4 the current month.
  const books = day(pm.booksStartDate);
  const monthStart = (k: number) => utc(books.getUTCFullYear(), books.getUTCMonth() + (k - 1), 1, 0);
  const monthEnd = (k: number) => new Date(Date.UTC(books.getUTCFullYear(), books.getUTCMonth() + k, 0, 23, 59, 59, 999));
  const monthLabel = (k: number) => monthStart(k).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  // ---------------------------------------------------------------- 2. Platform: staff and Entitlements
  log("Platform: platform staff and the Company's Entitlements");
  const platform = await db.user.create({
    data: { email: PLATFORM_STAFF_EMAIL, password: passwordHash, name: "Sukaan platform staff", role: "GLOBAL_ADMIN", phone: DEMO_PHONE },
    select: { id: true },
  });
  for (const capability of ["assoc", "sales"] as const) {
    const r = await setEntitlement(
      {
        companyId: C,
        capability,
        status: "active",
        source: "manual_override",
        reason: `Demo: ${capability === "assoc" ? "Association Management" : "Real Estate"} switched on for Hamar Homes by platform staff`,
        actor: { userId: platform.id, role: "GLOBAL_ADMIN" },
      },
      db as never,
    );
    note(`Entitlement: ${capability} is ${r.entitlement.status} for Hamar Homes (current use: ${r.currentUse.use})`);
  }

  // ---------------------------------------------------------------- 3. Staff Persons: the admin and a second admin
  // A hold is cleared only by a login linked to a Person, and never by anyone who touched the deal.
  // Ahmed (who will open and move every deal) gets a Person so his refusal is the real "nobody
  // clears their own hold" rule; Yusuf never touches a deal, so he can.
  await createPerson(db, { companyId: C, origin: "RECORDED", identity: { name: admin.name, phone: DEMO_PHONE }, userId: A });
  const second = await db.user.create({
    data: { email: SECOND_ADMIN_EMAIL, password: passwordHash, name: "Yusuf Omar Geedi", role: "ADMIN", phone: DEMO_PHONE, companyId: C, isActive: true },
    select: { id: true },
  });
  await createPerson(db, { companyId: C, origin: "RECORDED", identity: { name: "Yusuf Omar Geedi", phone: DEMO_PHONE }, userId: second.id });
  note(`Second admin: Yusuf Omar Geedi (${SECOND_ADMIN_EMAIL}); he touches no deal, so he may clear or uphold a hold`);

  // ---------------------------------------------------------------- 4. Association Management
  log("Association Management: Waberi Heights Owners' Association");
  const waberi = await db.building.findFirstOrThrow({ where: { companyId: C, code: "WH" }, select: { id: true, name: true } });
  const flats = await db.unit.findMany({
    where: { companyId: C, buildingId: waberi.id, unitNumber: { in: WABERI_UNITS }, isDeleted: false },
    select: { id: true, unitNumber: true, unitType: true },
    orderBy: { unitNumber: "asc" },
  });
  if (flats.length !== WABERI_UNITS.length) throw new Error(`expected ${WABERI_UNITS.length} Waberi Heights flats, found ${flats.length}`);
  const quotas = flats.map((f) => ({ unitId: f.id, basisPoints: QUOTA_BY_TYPE[f.unitType] ?? 0 }));
  const quotaSum = quotas.reduce((s, q) => s + q.basisPoints, 0);
  if (quotaSum !== 10_000) throw new Error(`quotas sum to ${quotaSum}, not 10000`);

  // The Association's own money account (a Cash & Bank Account, as the screen creates it). Its
  // ledger mirror moves into the Association's own Book the first time the Association posts.
  const assocBank = await db.account.create({
    data: { companyId: C, name: "Waberi Heights Association, Salaam Bank", code: "WHOA", type: "BANK", bankName: "Salaam Somali Bank", accountNumber: "0012-900-4471" },
    select: { id: true, name: true },
  });
  const association = await db.$transaction((tx) =>
    createAssociation(tx, { companyId: C, name: ASSOCIATION_NAME, moneyAccountId: assocBank.id, effectiveFrom: books, quotas, byUserId: A }),
  );
  const ownersOfFlats = await db.ownership.findMany({
    where: { companyId: C, unitId: { in: flats.map((f) => f.id) }, isActive: true, isDeleted: false },
    select: { unitId: true, personId: true, owner: { select: { name: true } } },
  });
  const distinctOwners = new Set(ownersOfFlats.map((o) => o.personId));
  note(`Association: ${ASSOCIATION_NAME}, ${flats.length} flats, ${distinctOwners.size} different Owners, quotas sum to ${quotaSum} basis points, effective ${ymd(books)}`);

  const lastMonth = 3;
  const budgetMinor = 240_000; // $2,400.00
  await createAssocBudget({ companyId: C, associationId: association.id, periodStart: monthStart(lastMonth), periodMonths: 1, totalMinor: budgetMinor, memo: "Cleaning, security, generator fuel, lift service", createdById: A });
  note(`Budget: ${money(budgetMinor)} for ${monthLabel(lastMonth)}`);
  const run = await runLevyRun({ companyId: C, associationId: association.id, periodStart: monthStart(lastMonth), createdById: A });
  const issued = run.levies.reduce((s, l) => s + l.amountMinor, 0);
  note(`Levy run (${run.status}): ${run.levies.length} levies, ${money(issued)} in total, due ${ymd(run.run.dueDate)}; numbers ${run.levies[0]?.levyNumber} to ${run.levies[run.levies.length - 1]?.levyNumber}`);

  // The part payment: the Owner of the four ground-floor flats pays $300.00 of what he owes.
  const payingUnit = flats.find((f) => f.unitNumber === "101")!;
  const payer = ownersOfFlats.find((o) => o.unitId === payingUnit.id)!;
  const bankMethod = await db.paymentMethod.findFirstOrThrow({ where: { companyId: C, name: "Bank transfer" }, select: { id: true } });
  const payment = await recordLevyPaymentNow({
    companyId: C,
    associationId: association.id,
    personId: payer.personId!,
    amountMinor: 30_000,
    paidAt: utc(monthStart(lastMonth).getUTCFullYear(), monthStart(lastMonth).getUTCMonth(), 12),
    paymentMethodId: bankMethod.id,
    notes: "Part payment, bank transfer",
    recordedById: A,
  });
  note(`Levy payment: ${payer.owner.name} paid ${money(30_000)} on ${ymd(payment.payment.paidAt)}, receipt ${payment.payment.receiptNumber}, applied ${payment.fit.toLowerCase()} to ${payment.allocations.length} levy(ies) oldest first; owed before: ${money(payment.owedBeforeMinor)}`);

  const statement = await getAssocOwnerStatement({ companyId: C, associationId: association.id, personId: payer.personId!, from: monthStart(lastMonth), to: monthEnd(lastMonth) }, db);
  note(`Owner statement (${payer.owner.name}, ${monthLabel(lastMonth)}): ${statement.lines.length} lines, arrears ${money(statement.arrears.totalMinor)}, credit ${money(statement.creditMinor)}, ties: ${statement.ties}`);

  const recon = await runAssocReconciliation({ companyId: C, associationId: association.id, periodStart: monthStart(lastMonth), periodEnd: monthEnd(lastMonth) }, db as never);
  note(`Reconciliation (${monthLabel(lastMonth)}): ${recon.result.status}; bank ${money(recon.result.bankMinor)}, fund ${money(recon.result.fundMinor)}, owners owe ${money(recon.result.ownersMinor)}, books net ${money(recon.result.bookNetMinor)}, difference ${money(recon.result.differenceMinor)}`);
  for (const c of recon.row.checks as Array<{ check: string; ok: boolean; line: string }>) note(`  ${c.ok ? "ok    " : "NOT OK"} ${c.line}`);

  // ---------------------------------------------------------------- 5. Real Estate
  log("Real Estate: Jazeera Beach Plots");
  const property = await db.property.create({ data: { companyId: C, name: "Jazeera Beach Plots" }, select: { id: true } });
  const salaam = await db.account.findFirstOrThrow({ where: { companyId: C, code: "SALAAM" }, select: { id: true, name: true } });

  /** An owner login (PROPERTY_OWNER) with its Person and identity number: what the handover's temporary gate needs. */
  async function ownerLogin(p: Party & { email: string }) {
    const u = await db.user.create({ data: { email: p.email, password: passwordHash, name: p.name, role: "PROPERTY_OWNER", phone: DEMO_PHONE, companyId: C, isActive: true }, select: { id: true } });
    const personId = (await ensureOwnerPerson(db, u.id))!;
    await updatePersonIdentity(db, personId, { idType: "NATIONAL_ID", nationalId: p.nationalId });
    return { userId: u.id, personId };
  }
  async function recordedPerson(p: Party) {
    return createPerson(db, { companyId: C, origin: "RECORDED", identity: { name: p.name, phone: DEMO_PHONE, idType: "NATIONAL_ID", nationalId: p.nationalId } });
  }
  /** A paper stored through the upload seam (the local folder in the demo) and recorded as a private core Document. */
  async function storePaper(unitId: string, kind: string, name: string, text: string) {
    const file = paper(name, text);
    const isIdentity = kind === "WITNESS" || kind === "IDENTITY_DOCUMENT";
    const r = await uploadFile(file, C, isIdentity ? "IDENTITY_CARD" : "OTHER", { name, description: `Title evidence (${kind})`, uploadedBy: A, context: "unit", companyId: C, visibility: "private" });
    if (!r.success || !r.document) throw new Error(`upload failed: ${r.error}`);
    const doc = await recordDocument(db, {
      companyId: C,
      uploadedById: A,
      name,
      fileName: name,
      description: `Title evidence (${kind})`,
      type: `TITLE_${kind}`,
      url: r.document.fileUrl,
      fileSize: file.size,
      fileType: file.mimetype,
      unitId,
      visibility: DOCUMENT_PRIVATE,
    });
    return doc.id;
  }

  /** The Unit, its seller (an Owner with a login) and its buyer (a login too); no chain yet. */
  async function preparePlot(spec: PlotSpec) {
    const unit = await db.unit.create({ data: { companyId: C, propertyId: property.id, unitNumber: spec.unitNumber, floorNumber: 0, unitType: "PLOT" }, select: { id: true } });
    const seller = await ownerLogin(spec.seller);
    await db.$transaction((tx) => createOwnershipRecord({ unitId: unit.id, companyId: C, ownerId: seller.userId, startDate: day(spec.seller.acquired), isActive: true }, tx));
    const buyer = await ownerLogin(spec.buyer);
    return { unitId: unit.id, seller, buyer };
  }

  /** The chain with its evidence: prior owner, seller, a sale deed, two identified witnesses, approvals, a tax receipt, a survey. */
  async function evidenceChain(spec: PlotSpec, unitId: string, sellerPersonId: string) {
    const chain = await createTitleChain(db, {
      companyId: C,
      unitId,
      plotNumber: spec.plotNumber,
      parcelNumber: spec.parcelNumber,
      plotDescription: spec.description,
      latitude: spec.latitude,
      longitude: spec.longitude,
      coordinateAccuracyM: 5,
      coordinateDecimals: 4,
      address: { line: spec.address.line, street: spec.address.street, locality: spec.address.locality, city: "Mogadishu", state: "Banadir", country: "Somalia" },
      byUserId: A,
    });
    const prior = await recordedPerson(spec.prior);
    await addTitleLink(db, { companyId: C, titleChainId: chain.id, owner: { personId: prior }, acquiredOn: day(spec.prior.from), relinquishedOn: day(spec.prior.to), acquiredBy: "ALLOCATION", byUserId: A });
    const sellerLink = await addTitleLink(db, { companyId: C, titleChainId: chain.id, owner: { personId: sellerPersonId }, acquiredOn: day(spec.seller.acquired), acquiredBy: "PURCHASE", byUserId: A });
    const ev = (kind: string, extra: Record<string, unknown>) => addTitleEvidence(db, { companyId: C, titleChainId: chain.id, kind: kind as never, byUserId: A, ...extra });
    await ev("SALE_DEED", { titleLinkId: sellerLink.id, issuedOn: day(spec.seller.acquired), reference: `Deed ${spec.parcelNumber}/${spec.seller.acquired.slice(0, 4)}`, documentId: await storePaper(unitId, "SALE_DEED", `sale-deed-${spec.plotNumber}.pdf`, `sale deed, ${spec.prior.name} to ${spec.seller.name}, ${spec.seller.acquired}`) });
    for (const w of spec.witnesses) {
      const personId = await recordedPerson(w);
      await ev("WITNESS", { titleLinkId: sellerLink.id, person: { personId }, documentId: await storePaper(unitId, "WITNESS", `witness-id-${w.nationalId}.pdf`, `identity card of a witness`) });
    }
    await ev("ELDERS_APPROVAL", { titleLinkId: sellerLink.id, issuedOn: day(spec.seller.acquired), issuer: "Jazeera elders' council", documentId: await storePaper(unitId, "ELDERS_APPROVAL", `elders-approval-${spec.plotNumber}.pdf`, "elders' approval of the transfer") });
    await ev("MUNICIPAL_APPROVAL", { titleLinkId: sellerLink.id, issuedOn: day(spec.seller.acquired), issuer: "Wadajir district office", documentId: await storePaper(unitId, "MUNICIPAL_APPROVAL", `municipal-approval-${spec.plotNumber}.pdf`, "district approval of the transfer") });
    await ev("TAX_RECEIPT", { issuedOn: monthStart(lastMonth), issuer: "Banadir regional administration", reference: `PT-${spec.parcelNumber}`, documentId: await storePaper(unitId, "TAX_RECEIPT", `tax-receipt-${spec.plotNumber}.pdf`, "property tax receipt") });
    await ev("COORDINATE_SURVEY", { issuedOn: monthStart(lastMonth), issuer: "Licensed surveyor", note: `${spec.latitude}, ${spec.longitude} to 4 decimals, accuracy 5 m`, documentId: await storePaper(unitId, "COORDINATE_SURVEY", `survey-${spec.plotNumber}.pdf`, "coordinate survey") });
    const score = titleChainCompleteness(await loadTitleChainView(db, { companyId: C, unitId }));
    return { chainId: chain.id, score };
  }

  /** Listing, offer, deposit, closing attempt. Returns the close result (closed, or refused with its hold). */
  async function sell(unitId: string, buyerPersonId: string, askingMinor: number, offerMinor: number, depositMinor: number) {
    await attachInventoryItem(db, { companyId: C, unitId, effectiveFrom: monthStart(lastMonth), byUserId: A });
    const listing = await createListing(db, { companyId: C, unitId, askingPriceMinor: askingMinor, currency: "USD", state: "LISTED", byUserId: A });
    const deal = await openOffer({ companyId: C, byUserId: A, listingId: listing.id, buyerPersonId, offerPriceMinor: offerMinor });
    await reserve({ companyId: C, byUserId: A, dealId: deal.id, depositMinor, moneyAccountId: salaam.id, paymentMethodId: bankMethod.id });
    await startClosing({ companyId: C, byUserId: A, dealId: deal.id });
    const result = await close({ companyId: C, byUserId: A, dealId: deal.id });
    return { listingId: listing.id, dealId: deal.id, result };
  }

  // Plot 14: prepared, evidenced, sold, handed over.
  const a = await preparePlot(PLOTS.A);
  const aChain = await evidenceChain(PLOTS.A, a.unitId, a.seller.personId);
  note(`Plot 14: title chain ${aChain.score.score}/100 (${aChain.score.grade.toLowerCase().replace(/_/g, " ")}): ${PLOTS.A.prior.name} ${PLOTS.A.prior.from} to ${PLOTS.A.prior.to}, then ${PLOTS.A.seller.name}; coordinates to 4 decimals, two identified witnesses, deed, approvals, tax receipt`);
  const aSale = await sell(a.unitId, a.buyer.personId, 8_500_000, 8_200_000, 500_000);
  if (!aSale.result.closed) throw new Error(`Plot 14's sale was refused: ${aSale.result.reason}`);
  note(`Plot 14: listed at ${money(8_500_000)}, ${PLOTS.A.buyer.name} offered ${money(8_200_000)}, deposit ${money(500_000)} into ${salaam.name}, closing, CLOSED; the chain now ends with the buyer`);
  const transferDate = startOfUtcDay(today);
  // The route's own transaction options (UnitHandoverController): a handover writes a handful of rows and events.
  const runner = db as unknown as { $transaction: <T>(fn: (tx: Db) => Promise<T>, options?: { maxWait?: number; timeout?: number }) => Promise<T> };
  const handover = await runner.$transaction((tx) => handOverUnit(tx, UNIT_HANDOVER_PORTS, { companyId: C, unitId: a.unitId, saleRef: aSale.dealId, to: "pm", transferDate }), { maxWait: 10_000, timeout: 60_000 });
  note(`Plot 14: handed over into Property Management on ${handover.transferDate.slice(0, 10)}: sales role ${handover.detached.outcome.toLowerCase()}, Ownership moved to ${PLOTS.A.buyer.name}, PM role ${handover.attached.outcome.toLowerCase()}; disclosure recorded (subject to tenancy: ${handover.disclosure.tenancy.subjectToTenancy})`);

  // Plot 14A: a second record of the same land, just as well evidenced, whose sale is refused.
  const b = await preparePlot(PLOTS.B);
  const bChain = await evidenceChain(PLOTS.B, b.unitId, b.seller.personId);
  const bSale = await sell(b.unitId, b.buyer.personId, 7_900_000, 7_600_000, 400_000);
  if (bSale.result.closed) throw new Error("Plot 14A's sale closed; the double-sale check should have refused it");
  const kinds = [...new Set((bSale.result.hold.matches as Array<{ kind: string }>).map((m) => m.kind))];
  note(`Plot 14A: title chain ${bChain.score.score}/100, listed, offer by ${PLOTS.B.buyer.name}, deposit ${money(400_000)}, closing; CLOSE REFUSED, hold raised: ${kinds.join(", ")} (the deal stays in CLOSING; the hold is open for someone who never touched the deal to decide)`);

  // Plots 15 and 15A: prepared for the walkthrough (owners with logins, buyers with logins). Plot 15
  // gets its chain now; Plot 15A's chain is recorded over the API in the walkthrough, after Plot 15
  // has closed, so that Plot 15's own close is not held by a chain that does not exist yet.
  const c = await preparePlot(PLOTS.C);
  const cChain = await evidenceChain(PLOTS.C, c.unitId, c.seller.personId);
  const d = await preparePlot(PLOTS.D);
  note(`Plots 15 and 15A: prepared for the walkthrough (Plot 15's chain ${cChain.score.score}/100; Plot 15A has an owner and a buyer, and no chain yet)`);

  const refs: DemoRefs = {
    seededAt: new Date().toISOString(),
    companyId: C,
    logins: { admin: DEMO_ADMIN_EMAIL, secondAdmin: SECOND_ADMIN_EMAIL, platform: PLATFORM_STAFF_EMAIL, password: DEMO_PASSWORD },
    association: { id: association.id, name: ASSOCIATION_NAME, payingOwnerPersonId: payer.personId!, payingOwnerName: payer.owner.name },
    months: { last: ymd(monthStart(lastMonth)), current: ymd(monthStart(lastMonth + 1)), currentEnd: ymd(monthEnd(lastMonth + 1)) },
    money: { depositAccountId: salaam.id, depositAccountName: salaam.name, bankMethodId: bankMethod.id },
    plots: {
      sold: { unitId: a.unitId, unitNumber: PLOTS.A.unitNumber, dealId: aSale.dealId, holdUnitId: b.unitId, holdId: bSale.result.hold.id },
      forWalkthrough: {
        unitId: c.unitId,
        unitNumber: PLOTS.C.unitNumber,
        sellerPersonId: c.seller.personId,
        sellerName: PLOTS.C.seller.name,
        buyerPersonId: c.buyer.personId,
        buyerName: PLOTS.C.buyer.name,
        plotNumber: PLOTS.C.plotNumber,
        parcelNumber: PLOTS.C.parcelNumber,
        latitude: PLOTS.C.latitude,
        longitude: PLOTS.C.longitude,
      },
      forHold: {
        unitId: d.unitId,
        unitNumber: PLOTS.D.unitNumber,
        sellerPersonId: d.seller.personId,
        sellerName: PLOTS.D.seller.name,
        buyerPersonId: d.buyer.personId,
        buyerName: PLOTS.D.buyer.name,
        plotNumber: PLOTS.D.plotNumber,
        parcelNumber: PLOTS.D.parcelNumber,
        latitude: PLOTS.D.latitude,
        longitude: PLOTS.D.longitude,
      },
    },
  };
  // The admin's Person is what the hold compares; make sure the link took.
  if (!(await findPersonIdByLogin(db, A))) throw new Error("the admin's Person was not linked to the login");
  return { refs, lines };
}

export { PLOTS };
