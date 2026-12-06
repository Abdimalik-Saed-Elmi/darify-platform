// Ticket 92: how MongoDB 8.2 places an ABSENT and an explicit-NULL sort key, on a scratch database of
// this ticket's own mongod (never the shared fixture). Run: mongosh --quiet <uri> null-vs-absent-probe.js
const d = db.getSiblingDB("t92_scratch_null_probe");
d.u.drop();
d.u.insertMany([
  { _id: 1, buildingId: "b", floorNumber: 1, unitNumber: "101" },
  { _id: 2, buildingId: "a", floorNumber: 2, unitNumber: "201" },
  { _id: 3, buildingId: null, floorNumber: 1, unitNumber: "N" },
  { _id: 4, floorNumber: 1, unitNumber: "M" },
  { _id: 5, buildingId: "a", floorNumber: null, unitNumber: "X" },
  { _id: 6, buildingId: "a", unitNumber: "W" },
]);
const order = d.u.find({}).sort({ buildingId: 1, floorNumber: 1, unitNumber: 1 }).toArray().map((x) => x._id);
print(JSON.stringify({ server: db.version(), sort: "{buildingId:1, floorNumber:1, unitNumber:1}", order,
  reading: "absent and null compare EQUAL and sort FIRST; the tie between them falls to the next key (unitNumber M before N, W before X)" }));
d.dropDatabase();
