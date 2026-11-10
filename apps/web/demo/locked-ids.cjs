// Locked-state sweep helper: reads ids the sweep needs straight from the demo database (own port only).
// env: LOCKED_API_DIR (the API worktree, for its prisma client), LOCKED_DB_URL.
//   node demo/locked-ids.cjs            prints JSON
//   node demo/locked-ids.cjs unsell sales|assoc     removes that Entitlement (Current Use none, i.e. never sold)
const path = require("path");
const dir = process.env.LOCKED_API_DIR;
if (!dir || !process.env.LOCKED_DB_URL) { console.error("set LOCKED_API_DIR and LOCKED_DB_URL"); process.exit(2); }
process.env.DATABASE_URL = process.env.LOCKED_DB_URL;
const { PrismaClient } = require(path.join(dir, "node_modules/@prisma/client"));
const p = new PrismaClient();
(async () => {
  const [cmd, cap] = process.argv.slice(2);
  if (cmd === "unsell") {
    const r = await p.entitlement.deleteMany({ where: { capability: cap } });
    console.log(JSON.stringify({ unsold: cap, deleted: r.count }));
    return;
  }
  const company = await p.company.findFirst({ where: { name: { contains: "Hamar" } }, select: { id: true, name: true } });
  const sel = { id: true, bookRef: true };
  const ledger = await p.ledgerAccount.findMany({ where: { companyId: company.id, bookRef: { not: null } }, select: { ...sel, name: true } });
  const entries = await p.journalEntry.findMany({ where: { companyId: company.id, bookRef: { not: null } }, select: { ...sel, sourceType: true }, take: 5 });
  const salesEntries = await p.journalEntry.findMany({ where: { companyId: company.id, sourceType: { startsWith: "SALES" } }, select: { id: true, sourceType: true, bookRef: true, memo: true }, take: 5 });
  const salesEntryCount = await p.journalEntry.count({ where: { companyId: company.id, sourceType: { startsWith: "SALES" } } });
  const assocEntryCount = await p.journalEntry.count({ where: { companyId: company.id, bookRef: { not: null } } });
  const accounts = await p.account.findMany({ where: { companyId: company.id, bookRef: { not: null } }, select: { ...sel, name: true } });
  const sourceTypes = (await p.journalEntry.groupBy({ by: ["sourceType"], where: { companyId: company.id }, _count: true })).map((g) => [g.sourceType, g._count]);
  const entitlements = await p.entitlement.findMany({ where: { companyId: company.id }, select: { capability: true, status: true, source: true } });
  const events = await p.unitEvent.groupBy({ by: ["module"], where: { companyId: company.id }, _count: true });
  const assocUnit = await p.unitEvent.findFirst({ where: { companyId: company.id, module: "assoc" }, select: { unitId: true } });
  const salesUnit = await p.unitEvent.findFirst({ where: { companyId: company.id, module: "sales" }, select: { unitId: true } });
  const users = await p.user.findMany({ where: { email: { in: ["ahmed@gmail.com", "yusuf.admin@hamarhomes.test", "platform.staff@sukaan.test"] } }, select: { id: true, email: true } });
  console.log(JSON.stringify({ company, ledger, entries, salesEntries, salesEntryCount, assocEntryCount, accounts, sourceTypes, entitlements, unitEvents: events, assocUnitId: assocUnit && assocUnit.unitId, salesUnitId: salesUnit && salesUnit.unitId, users }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); }).finally(() => p.$disconnect());
