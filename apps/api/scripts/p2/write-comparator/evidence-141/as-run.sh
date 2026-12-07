#!/usr/bin/env bash
# Issue #141 - the proof as run, from the worktree root, on scratch resources only: one mongod per route on
# P2_MONGO_PORT, arms P2_ARM_MONGO_PORT/P2_ARM_PG_PORT, PostgreSQL databases p202_w141* (each dropped after its
# run). The shared fixture (27017) is only read. Express on BOTH arms (MongoDB, PostgreSQL): no route is ported.
#
#   bash apps/api/scripts/p2/write-comparator/evidence-141/as-run.sh <scratch-dir> <evidence-dir>
#
# Per route (B2 image, B3 gallery):
#   run 1     a from-nothing lane, run.ts on the fixture as loaded
#   run 2     the fixture RE-LOADED and the arms RESTARTED, run.ts again; the two reports must be byte-identical
#   plant     upload-byte-flipped: fixture re-loaded, arms restarted, the PostgreSQL arm sent the same multipart
#             body with ONE byte of its first file part changed
# The binding's scenario files hold the #141 proof scenarios only, so each clean run answers FAIL ON COVERAGE BY
# NAME (the guard tags #107's port adds) and run-lane.sh stops after it; this script therefore judges the reports
# itself, from their JSON: a clean run must have failedScenarios [] and every scenario PASS; the plant run must
# have landed and failed at least one scenario, with a difference inside a <large-field ...> fingerprint.
# THE VERDICT IS THE EXIT CODE AND verdict.json: 0 every route proven, 1 not.
set -u
export MSYS_NO_PATHCONV=1
S="${1:?scratch dir}"; E="${2:?evidence dir}"
LANE=apps/api/scripts/p2/write-comparator/run-lane.sh
export P2_MONGO_PORT="${P2_MONGO_PORT:-27827}" P2_ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4941}" P2_ARM_PG_PORT="${P2_ARM_PG_PORT:-4942}"
mkdir -p "$E"
for kind in image gallery; do
  export P2_ROUTE="POST /api/v1/admin/buildings/upload/:buildingId/$kind" P2_PG_DB="p202_w141$kind"
  O="$S/$kind"
  bash $LANE "$O" "$S/db-$kind" mongod replset source pgdb ddl load serve compare
  bash $LANE "$O" "$S/db-$kind" compare2
  P2_PLANTS=upload-byte-flipped P2_PLANT_SET=upload-byte-flipped bash $LANE "$O" "$S/db-$kind" plants
  bash $LANE "$O" "$S/db-$kind" stop dropdbs
  mkdir -p "$E/$kind"
  for f in report-run1.json report-run2.json report-plant-upload-byte-flipped.json plants.json; do [ -f "$O/$f" ] && cp "$O/$f" "$E/$kind/$f"; done
  cmp "$O/report-run1.json" "$O/report-run2.json" > "$E/$kind/cmp-run1-run2.txt" 2>&1
  printf 'cmp report-run1.json report-run2.json -> exit %s\n' "$?" >> "$E/$kind/cmp-run1-run2.txt"
done
node -e '
const fs = require("fs"), path = require("path");
const E = process.argv[1], out = {};
let ok = true;
for (const kind of ["image", "gallery"]) {
  const rd = (f) => { try { return JSON.parse(fs.readFileSync(path.join(E, kind, f), "utf8")); } catch { return null; } };
  const r1 = rd("report-run1.json"), r2 = rd("report-run2.json"), p = rd("report-plant-upload-byte-flipped.json");
  const cmp = fs.readFileSync(path.join(E, kind, "cmp-run1-run2.txt"), "utf8").trim().endsWith("exit 0");
  const clean = (r) => Boolean(r) && r.failedScenarios.length === 0 && r.scenarios.length > 0 && r.scenarios.every((s) => s.verdict === "PASS") && r.coverage.unknownTags.length === 0 && r.afterLastScenario.length === 0;
  const coverageOnly = (r) => Boolean(r) && r.coverage.missing.every((t) => t.startsWith("guard:"));
  const fpDiff = (p && p.scenarios.flatMap((s) => s.differences).filter((d) => /<large-field /.test(JSON.stringify(d)))) || [];
  const plantRed = Boolean(p) && p.exitCode === 1 && p.plant && p.plant.landed === true && p.failedScenarios.length > 0 && fpDiff.length > 0;
  const v = { run1Clean: clean(r1), run2Clean: clean(r2), failsOnlyOnGuardCoverage: coverageOnly(r1) && coverageOnly(r2), reportsByteIdentical: cmp, plantLandedAndRed: plantRed, plantFailedScenarios: p ? p.failedScenarios : null, plantFingerprintDifferences: fpDiff.map((d) => d.where) };
  v.proven = v.run1Clean && v.run2Clean && v.failsOnlyOnGuardCoverage && v.reportsByteIdentical && v.plantLandedAndRed;
  ok = ok && v.proven;
  out[kind] = v;
}
fs.writeFileSync(path.join(E, "verdict.json"), JSON.stringify({ proven: ok, routes: out }, null, 2) + "\n");
process.stdout.write(JSON.stringify({ proven: ok }) + "\n");
process.exit(ok ? 0 : 1);
' "$(cygpath -w "$E")"

# THE EXISTING JSON SCENARIO FILE, UNCHANGED (persons-at-pin/). Every write route bound before #141 is NestJS's at
# main and gone from core-writes/inventory.json, so no JSON scenario file can run Express-vs-Express on this tree.
# The run therefore took the last tree where POST /persons is Express - 8c2224c1, whose write-comparator directory
# is identical to main's - with THIS PR's comparator commit cherry-picked onto it (8d999e8a, a local scratch branch,
# not pushed: run.ts, multipart.ts, large-fields.ts, Document in the model set), and ran that tree's own lane:
#   cd <8c2224c1 + the #141 comparator commit>
#   P2_MONGO_PORT=27828 P2_ARM_MONGO_PORT=4943 P2_ARM_PG_PORT=4944 P2_PG_DB=p202_w141persons ENABLED_MODULES=assoc,sales \
#   P2_ROUTE="POST /api/v1/admin/persons" bash apps/api/scripts/p2/write-comparator/run-lane.sh <out> <dbpath> \
#     mongod replset source pgdb ddl load serve compare compare2 stop dropdbs
# -> lane exit 0: run 1 PASS, run 2 PASS (47/47 scenarios, coverage missing none), cmp 0; both arms 8d999e8a, clean.
