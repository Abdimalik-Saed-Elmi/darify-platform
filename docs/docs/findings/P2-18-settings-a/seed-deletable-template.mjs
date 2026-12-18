/*
 * P2-18 (issue #221): ONE E-MAIL TEMPLATE THE DELETE LANE MAY DELETE, put into the lane's scratch SOURCE COPY before the
 * load, so both arms hold the same row with the same stamps. The fixture has only defaults, which the route refuses to
 * delete, and a template made during the run carries each arm's own clock, which the frozen judge compares on a deleted
 * row. Run from apps/api. Writes only to the lane's own mongod (the port range run-lane.sh allows), never the fixture.
 */
import { createRequire } from "node:module";
import path from "node:path";
const { MongoClient, ObjectId } = createRequire(path.join(process.cwd(), "package.json"))("mongodb");
const uri = process.env.M2_LANE_MONGO_URI ?? "";
if (!/^mongodb:\/\/127\.0\.0\.1:278[0-3]\d\//.test(uri)) throw new Error("M2_LANE_MONGO_URI is not a lane's own mongod (27800-27839)");
const client = await new MongoClient(uri).connect();
try {
  const templates = client.db("p202_src").collection("email_templates");
  const of = await templates.findOne({ type: "OTHER", isDefault: true });
  if (!of) throw new Error("the source copy has no default OTHER template to take the Company from");
  const at = new Date("2026-11-01T09:00:00.000Z");
  await templates.insertOne({ ...of, _id: new ObjectId("665f00000000000000221001"), name: "P2-18 To Delete", subject: "A draft", htmlBody: "<p>A draft</p>", isDefault: false, isActive: false, createdAt: at, updatedAt: at });
  console.log(`seeded; email_templates now ${await templates.countDocuments()}`);
} finally {
  await client.close();
}
