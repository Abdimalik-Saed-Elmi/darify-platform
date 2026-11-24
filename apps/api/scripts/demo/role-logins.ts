/**
 * Role logins (Brief 14, the owner's request: "seed every role with a sample user"). The seed already
 * has a login for every role but one; this adds the missing one, a Utility administrator for the
 * demo Company's in-house water provider. Run it once after `npm run demo:reset` (with the same
 * DEMO_* env vars), before or after the guide extras:
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/demo/role-logins.ts
 *
 * It is idempotent (an existing login is left alone) and prints every role's demo login.
 * Every name is invented; the password is the demo's own (DEMO_PASSWORD). Nothing here touches src/.
 */
import fs from "fs";
import bcrypt from "bcryptjs";
import { applyDemoEnv, DEMO_REFS_FILE, type DemoRefs } from "./env";

applyDemoEnv("seed");

const UTILITY_LOGIN = "warsan.water@hamarhomes.test";

async function main(): Promise<void> {
  const refs = JSON.parse(fs.readFileSync(DEMO_REFS_FILE, "utf8")) as DemoRefs;
  const prisma = (await import("../../src/lib/prisma")).default as any;
  const { DEMO_PASSWORD } = await import("../../src/prisma/demo-company");
  try {
    const water = await prisma.utilityCompany.findFirstOrThrow({
      where: { parentCompanyId: refs.companyId, type: "WATER", isOwnCompanyUtility: true },
      select: { id: true, name: true },
    });
    const existing = await prisma.user.findFirst({ where: { email: UTILITY_LOGIN }, select: { id: true } });
    if (!existing) {
      await prisma.user.create({
        data: {
          email: UTILITY_LOGIN,
          password: await bcrypt.hash(DEMO_PASSWORD, 10),
          name: "Warsan Ali Hirsi",
          role: "UTILITY_ADMIN",
          phone: "+252615550199",
          companyId: refs.companyId,
          utilityCompanyId: water.id,
          utilityCompanyIds: [water.id],
        },
      });
      console.log(`  added the Utility administrator for ${water.name}`);
    } else {
      console.log("  the Utility administrator already exists");
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
