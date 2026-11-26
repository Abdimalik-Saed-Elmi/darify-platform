// seventeen.mjs <mongoUrl> <db> : every stored double that does NOT survive 16 significant digits, by collection.field
import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/package.json');
const { MongoClient, Double } = require('mongodb');
const [,, url, dbn] = process.argv;
const c = new MongoClient(url); await c.connect(); const db = c.db(dbn);
const out = {}; let doubles = 0, at = 0;
for (const { name } of await db.listCollections().toArray()) {
  for await (const doc of db.collection(name).find({}, { promoteValues: true })) {
    const walk = (n, p) => { if (n === null || n === undefined) return;
      if (typeof n === 'number') { if (!Number.isInteger(n)) { doubles++; if (Number(n.toPrecision(16)) !== n) { at++; const k = name + '.' + p; (out[k] ??= { n: 0, sample: n, to16: Number(n.toPrecision(16)), id: String(doc._id) }).n++; } } return; }
      if (Array.isArray(n)) return n.forEach((x) => walk(x, p + '[]'));
      if (typeof n === 'object' && n.constructor === Object) for (const [k, v] of Object.entries(n)) walk(v, p ? p + '.' + k : k); };
    walk(doc, '');
  }
}
console.log(JSON.stringify({ database: dbn, nonIntegerDoubles: doubles, needSeventeenDigits: at, byField: out }, null, 1));
await c.close();
