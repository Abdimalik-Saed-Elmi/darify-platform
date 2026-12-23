#!/usr/bin/env node
/*
 * M2 (m2-core-admin) — INITIATE THIS LANE'S mongod AS A ONE-NODE REPLICA SET, and say why.
 *
 * THE FINDING THAT MADE THIS NECESSARY, and it is about the harness and not about the port: this
 * lane's first comparator pass reported four read routes answering 500 on the MongoDB side and 200
 * on the PostgreSQL side - the reverse of every difference M1c found. The cause was not the
 * migration. It was
 *
 *     Invalid `db.ownership.updateMany()` invocation in src/business/core/ownership.service.ts:100
 *     Prisma needs to perform transactions, which requires your MongoDB server to be run as a
 *     replica set.
 *
 * from `writeOwnershipOccupancyCache`, reached FROM A GET HANDLER. The shared mongod on 27017 is
 * the replica set `rs0`, so M1c never met this; this lane's own mongod was started standalone and
 * every read that writes the occupancy cache failed on it. Declaring those four as differences
 * would have declared a property of this lane's own mongod as a property of the port.
 *
 * (The sub-finding is worth keeping even after this fix: THREE READ ROUTES WRITE. A GET that
 * updates a cache cannot be re-run as a pure comparison, and it is the reason this lane's mongod
 * needs a replica set at all.)
 *
 *   node scripts/m2/init-lane-replica-set.mjs        exits 0 once the node is PRIMARY
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MongoClient } = require('mongodb');

const HOST = process.env.M2_LANE_MONGO_HOST || '127.0.0.1:27201';
const SET = process.env.M2_LANE_REPLSET || 'm2core';

const direct = new MongoClient(`mongodb://${HOST}/?directConnection=true`, { serverSelectionTimeoutMS: 5000 });
await direct.connect();
const admin = direct.db('admin');
try {
  const hello = await admin.command({ hello: 1 });
  if (!hello.setName) {
    try {
      await admin.command({ replSetInitiate: { _id: SET, members: [{ _id: 0, host: HOST }] } });
      console.log(`replSetInitiate sent for ${SET} with one member ${HOST}`);
    } catch (e) {
      if (!/already initialized/i.test(String(e.message))) throw e;
      console.log(`${SET} was already initialised`);
    }
  } else {
    console.log(`already a replica set: setName=${hello.setName}`);
  }

  for (let i = 0; i < 60; i += 1) {
    const h = await admin.command({ hello: 1 });
    if (h.isWritablePrimary === true || h.ismaster === true) {
      console.log(`PRIMARY: setName=${h.setName} me=${h.me} - transactions are available`);
      process.exit(0);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.error('INIT-REPLICA-SET: the node never reported itself writable primary');
  process.exit(2);
} finally {
  await direct.close();
}
