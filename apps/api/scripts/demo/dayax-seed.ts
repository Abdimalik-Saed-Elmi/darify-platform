/**
 * The Dayax Apartments story (Brief 16): the little that must exist BEFORE January 2026. Run once after
 * `npm run demo:reset` (same DEMO_* env vars), before the click-through (scripts/demo/dayax-click.cjs):
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/demo/dayax-seed.ts
 *
 * The demo Company, its logins, its Cash and Bank accounts, its Books Start Date and the two switched
 * modules are the reset's. This adds only the four buyers as recorded Persons, because no screen records
 * a Person who owns nothing yet (the handover dialog gives a login to an EXISTING Person; the committee
 * picker and the offer form only pick). Everything from "Register Dayax Apartments" on is clicked.
 *
 * It writes through the core Person service, never a collection. Idempotent: a buyer already recorded
 * (same national id) is left alone. The ids are printed and saved to .demo/dayax-state.json.
 */
import fs from "fs";
import path from "path";
import { applyDemoEnv, DEMO_DIR, DEMO_REFS_FILE, type DemoRefs } from "./env";

applyDemoEnv("seed");

export const DAYAX_BUYERS = [
  { key: "hodan", name: "Hodan Cumar", nationalId: "DX-1001", phone: "+252615551001" },
  { key: "cali", name: "Cali Nuur", nationalId: "DX-1002", phone: "+252615551002" },
  { key: "zahra", name: "Zahra Maxamed", nationalId: "DX-1003", phone: "+252615551003" },
  { key: "faarax", name: "Faarax Yuusuf", nationalId: "DX-1004", phone: "+252615551004" },
] as const;

async function main(): Promise<void> {
  const refs = JSON.parse(fs.readFileSync(DEMO_REFS_FILE, "utf8")) as DemoRefs;
  const prisma = (await import("../../src/lib/prisma")).default as any;
  const { createPerson } = await import("../../src/areas/core/person.service");
  const stateFile = path.join(DEMO_DIR, "dayax-state.json");
  const buyers: Record<string, { personId: string; name: string }> = {};
  try {
    for (const b of DAYAX_BUYERS) {
      const existing = await prisma.person.findFirst({ where: { companyId: refs.companyId, nationalId: b.nationalId, isDeleted: false }, select: { id: true } });
      const personId: string =
        existing?.id ??
        (await createPerson(prisma, { companyId: refs.companyId, origin: "RECORDED", identity: { name: b.name, phone: b.phone, idType: "NATIONAL_ID", nationalId: b.nationalId } }));
      buyers[b.key] = { personId, name: b.name };
      console.log(`  ${existing ? "already recorded" : "recorded"}: ${b.name} (${b.nationalId}) ${personId}`);
    }
    // A fresh seed starts the click-through from its first step.
    fs.writeFileSync(stateFile, JSON.stringify({ seededAt: new Date().toISOString(), companyId: refs.companyId, buyers }, null, 2) + "\n", "utf8");
    console.log(`  saved ${stateFile}`);
    // Browser sessions kept by the click-through belong to the database that was just wiped.
    for (const f of fs.readdirSync(DEMO_DIR)) if (/^dayax-session-.*\.json$/.test(f)) fs.rmSync(path.join(DEMO_DIR, f), { force: true });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
