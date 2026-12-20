/*
 * SWITCHES PROPERTY MANAGEMENT ON FOR ONE COMPANY, as the first platform administrator. No screen does it yet.
 *
 *   node scripts/install/property-management.js <the Company's e-mail>
 *
 * It goes through the app's own function for it, so the change is recorded as any other. Run twice, it changes nothing.
 */
const { Stop, openDatabase, connect, run } = require("./postgres");

run(async () => {
  const email = process.argv[2];
  if (!email || process.argv.length > 3) throw new Stop("Say which Company: property-management.js <the Company's e-mail>");
  const db = connect(await openDatabase());
  const { setEntitlement, companyCurrentUse } = require("../../dist/areas/platform/entitlements/entitlement.service");
  try {
    const company = await db.company.findFirst({ where: { email: { equals: email, mode: "insensitive" }, isDeleted: false }, select: { id: true, name: true } });
    if (!company) throw new Stop(`No Company has the e-mail ${email}. It is the one on the Company's page, not its administrator's.`);
    if ((await companyCurrentUse(company.id, "pm")).use === "full") {
      console.log(`Property Management is on for ${company.name} already.`);
      return 0;
    }
    const actor = await db.user.findFirst({ where: { role: "GLOBAL_ADMIN", isActive: true, isDeleted: false }, orderBy: { createdAt: "asc" }, select: { id: true, role: true } });
    if (!actor) throw new Stop("There is no platform administrator yet.");
    await setEntitlement({ companyId: company.id, capability: "pm", status: "active", reason: "Switched on from the server", actor: { userId: actor.id, role: actor.role } });
    console.log(`Property Management is on for ${company.name}.`);
    return 0;
  } finally {
    await db.$disconnect();
    await require("../../dist/lib/prisma").default.$disconnect();
  }
});
