/**
 * Guide messages: fills the Messages log (outbound email, WhatsApp and SMS) with a believable week of
 * rent reminders and receipts, so the screen the guide photographs is not empty. Run after
 * guide-extras.ts (or on its own after demo:reset):
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/demo/guide-messages.ts
 *
 * Every name and number is invented. Nothing is sent anywhere: these are rows in the demo database.
 */
import fs from "fs";
import { applyDemoEnv, DEMO_REFS_FILE, demoDatabaseUrl, type DemoRefs } from "./env";

applyDemoEnv("seed");

const ROWS = [
  { channel: "SMS", to: "+252610000101", subject: null, status: "SENT", daysAgo: 1, hour: 9, body: "Dear Asha, your rent of $450 for Hodan Towers 201 was due on the 5th. Please pay by EVC Plus, eDahab or Salaam Bank. Thank you, Hamar Homes." },
  { channel: "WHATSAPP", to: "+252610000102", subject: null, status: "SENT", daysAgo: 1, hour: 9, body: "Dear Yusuf, a reminder that rent of $420 for Hodan Towers 102 is due on the 5th. Your invoice is attached. Hamar Homes." },
  { channel: "EMAIL", to: "hawa.abdullahi@hamarhomes.test", subject: "Rent reminder, Bakara Plaza G02", status: "SENT", daysAgo: 2, hour: 10, body: "Dear Hawa, rent of $650 for Bakara Plaza G02 fell due on the 5th. Please settle it this week. Hamar Homes." },
  { channel: "SMS", to: "+252610000104", subject: null, status: "FAILED", daysAgo: 2, hour: 10, error: "Number not reachable", body: "Dear Abdikadir, your rent of $600 for Bakara Plaza G04 is overdue. Please pay as soon as you can. Hamar Homes." },
  { channel: "EMAIL", to: "mustafe.abdi@hamarhomes.test", subject: "Receipt RCP-2026-00071", status: "SENT", daysAgo: 3, hour: 14, body: "Thank you, Mustafe. We received $460.00 for Hodan Towers 103 by EVC Plus. Your receipt is attached. Hamar Homes." },
  { channel: "SMS", to: "+252610000106", subject: null, status: "SENT", daysAgo: 3, hour: 9, body: "Dear Guled, rent of $480 for Hodan Towers 403 is due on the 5th. Pay by EVC Plus or Salaam Bank. Hamar Homes." },
  { channel: "WHATSAPP", to: "+252610000107", subject: null, status: "SENT", daysAgo: 4, hour: 11, body: "Dear Najma, thank you for your payment of $220.00. The remaining $220.00 is due on the 5th. Hamar Homes." },
  { channel: "SMS", to: "+252610000108", subject: null, status: "SENT", daysAgo: 6, hour: 9, body: "Dear Said, rent of $390 for Bakara Plaza 103 is due on the 5th. Hamar Homes." },
] as const;

async function main() {
  if (!fs.existsSync(DEMO_REFS_FILE)) throw new Error(`no ${DEMO_REFS_FILE}: run \`npm run demo:reset\` first`);
  const refs = JSON.parse(fs.readFileSync(DEMO_REFS_FILE, "utf8")) as DemoRefs;
  const { decideDemoSeedRun } = await import("../../src/prisma/demo-seed-guard");
  const decision = decideDemoSeedRun({ databaseUrl: demoDatabaseUrl(), productionUrl: undefined, confirmed: true, allowRemote: false });
  if (!decision.ok) throw new Error(`refused: ${decision.reason}`);
  const prisma = (await import("../../src/lib/prisma")).default as any;
  try {
    const admin = await prisma.user.findFirstOrThrow({ where: { email: refs.logins.admin, companyId: refs.companyId }, select: { id: true } });
    for (const r of ROWS) {
      const at = new Date(Date.now() - r.daysAgo * 86_400_000);
      at.setUTCHours(r.hour, 12, 0, 0);
      await prisma.outboundMessage.create({
        data: {
          companyId: refs.companyId, sentById: admin.id, channel: r.channel, to: r.to, subject: r.subject, body: r.body,
          status: r.status, createdAt: at, ...("error" in r ? { error: r.error } : {}),
        },
      });
    }
    console.log(`Messages: ${ROWS.length} outbound messages on the log`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
