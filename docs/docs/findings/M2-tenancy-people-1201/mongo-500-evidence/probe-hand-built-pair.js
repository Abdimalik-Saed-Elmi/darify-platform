const path = require("path");
const { PrismaClient } = require(path.join(process.cwd(), "node_modules", "@prisma", "client"));
const p = new PrismaClient({ datasources: { db: { url: "mongodb://127.0.0.1:27341/m2_tenancy_mongo?replicaSet=m2ten" } } });
(async () => {
  const b = (await p.building.findMany({ select: { id: true } })).map((x) => x.id);
  const t = (await p.tenant.findFirst({ select: { id: true } })).id;
  const some = (bid) => ({ leaseTenants: { some: { isDeleted: false, lease: { isDeleted: false, unit: { buildingId: bid, isDeleted: false } } } } });
  const none = { leaseTenants: { none: { isDeleted: false, lease: { isDeleted: false } } } };
  const tries = {
    "some only, 1 building": some(b[0]),
    "some only, in 2": some({ in: b.slice(0, 2) }),
    "none only": none,
    "OR [some, none]": { OR: [some(b[0]), none] },
    "id + OR [some, none]": { id: t, isDeleted: false, OR: [some(b[0]), none] },
    "OR [none]": { OR: [none] },
    "OR [some]": { OR: [some(b[0])] },
  };
  for (const [k, where] of Object.entries(tries)) {
    try { const n = await p.tenant.findFirst({ where, select: { id: true } }); console.log("OK  ", k, !!n); }
    catch (e) { console.log("FAIL", k, (String(e.message).match(/caused by :: [^,]*/) || [""])[0]); }
  }
  await p.$disconnect();
})();
