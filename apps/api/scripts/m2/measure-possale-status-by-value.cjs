// M2 ticket 59: PosSale.status split by VALUE (measure-isset-fields.mjs classes both enum values as "set").
// Usage: node scripts/m2/measure-possale-status-by-value.cjs <apps/api path>  (lane 27411 m2_iis_plant_src vs m2_iis_pg). Exit 0 = CLEAN.
const API=process.argv[2];
const { MongoClient } = require(API+"/node_modules/mongodb");
const { PrismaClient } = require(API+"/node_modules/.prisma/client-postgres");
(async()=>{ const m=new MongoClient("mongodb://127.0.0.1:27411/?replicaSet=m2iis"); await m.connect();
 const docs=await m.db("m2_iis_plant_src").collection("PosSale").find({},{projection:{status:1}}).toArray();
 const src=new Map(docs.map(d=>[d._id.toHexString(), d.status===undefined?"ABSENT":d.status===null?"NULL":d.status]));
 const pg=new PrismaClient({datasourceUrl:"postgresql://sukaan:sukaan@localhost:5432/m2_iis_pg"});
 const rows=await pg.$queryRawUnsafe('select legacy_id, status::text as s from pos_sale');
 const cross={}; let bad=0; for (const r of rows){ const s=src.get(r.legacy_id); const k=`${s} -> ${r.s===null?"NULL":r.s}`; cross[k]=(cross[k]||0)+1; if ((s==="COMPLETED"||s==="VOIDED") && r.s!==s) bad++; }
 const out={note:"PosSale.status BY VALUE, m2_iis_plant_src (27411) vs m2_iis_pg, joined on legacy_id; the value class 'set' in 09-isset-measure.json split into COMPLETED / VOIDED", sourceDocuments:docs.length, pgRows:rows.length, sourceToColumn:cross, valueChanged:bad, verdict: bad===0 && rows.length===docs.length ? "CLEAN":"STOP"};
 console.log(JSON.stringify(out,null,2)); await m.close(); await pg.$disconnect(); process.exit(out.verdict==="CLEAN"?0:1); })();
