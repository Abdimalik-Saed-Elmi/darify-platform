# P3-3 (#155) plant runner: apply one edit, assert it LANDED, run the named tests (vitest JSON), revert with
# `git checkout -- <file>`, and compare `git hash-object <file>` with `git rev-parse HEAD:<file>`.
import json, os, subprocess, sys
API = "C:/dev/w155/apps/api"
REPO = "C:/dev/w155"
OUT = sys.argv[1]
ONLY = sys.argv[2:] 
PG = "postgresql://sukaan:sukaan@localhost:5432/p3_155_scratch"
PLANTS = [
  ("no-for-update-on-delete", "the race: DELETE /unit-types takes no row lock before it counts",
   "apps/api/src/areas/core/unit-type/infrastructure/prisma-unit-type.repository.ts",
   "`SELECT id FROM unit_type WHERE id = $1 FOR UPDATE`", "`SELECT id FROM unit_type WHERE id = $1`",
   ["src/areas/core/unit/unit-rulings.postgres.test.ts"]),
  ("no-for-share-on-assign", "the race: a unit write that points a Unit at a type reads it without FOR SHARE",
   "apps/api/src/areas/core/unit/infrastructure/prisma-unit.repository.ts",
   "AND is_deleted = false AND is_active = true FOR SHARE`", "AND is_deleted = false AND is_active = true`",
   ["src/areas/core/unit/unit-rulings.postgres.test.ts"]),
  ("type-recheck-ignored-on-update", "the race: update takes the lock but ignores that the type is gone",
   "apps/api/src/areas/core/unit/application/edit-units.ts",
   "if (body.unitTypeId && !(await tx.units.lockUnitTypeForAssignment(body.unitTypeId, companyId))) throw refused(UNIT_TYPE_UNAVAILABLE);",
   "if (body.unitTypeId) await tx.units.lockUnitTypeForAssignment(body.unitTypeId, companyId);",
   ["src/areas/core/unit/unit-rulings.postgres.test.ts", "src/areas/core/unit/application/unit-services.test.ts"]),
  ("audit-outside-the-transaction", "row 16: the audit trail bound to the process client, not the transaction's",
   "apps/api/src/areas/core/unit/infrastructure/prisma-unit-transactions.ts",
   "audit: new UnitAuditRows(tx) }", "audit: new UnitAuditRows(prisma) }",
   ["src/areas/core/unit/unit-rulings.postgres.test.ts", "src/gateway/units-handover.test.ts"]),
  ("work-outside-the-transaction", "row 16: the unit write run on the process client, not in the audit row's transaction",
   "apps/api/src/areas/core/unit/infrastructure/prisma-unit-transactions.ts",
   "units: new UnitRows(tx as unknown as UnitDb, this.pm)", "units: new UnitRows(prisma as unknown as UnitDb, this.pm)",
   ["src/areas/core/unit/unit-rulings.postgres.test.ts", "src/gateway/units-handover.test.ts"]),
  ("service-accepts-sub-cent", "row 15: the service's two-decimal check on the Unit's money",
   "apps/api/src/areas/core/unit/domain/unit.ts",
   "  const errors: Record<string, string[]> = {};\n  if (!body) return errors;", "  const errors: Record<string, string[]> = {};\n  if (body || !body) return errors;",
   ["src/areas/core/unit/unit-rulings.postgres.test.ts", "src/areas/core/unit/application/unit-services.test.ts"]),
  ("strict-money-reverted-to-loose", "row 15: the unit schemas' rents back on the loose coerce",
   "apps/api/src/validation/admin/building/BuildingValidation.ts",
   "const strictRent = strictMoneyAround(z.coerce.number().min(0).optional().nullable());", "const strictRent = z.coerce.number().min(0).optional().nullable();",
   ["src/validation/admin/building/BuildingValidation.strict-money.test.ts", "src/gateway/units-handover.test.ts"]),
  ("default-rent-check-removed", "row 15: POST /buildings' service check of the default rent",
   "apps/api/src/areas/core/building/domain/building.ts",
   "if (rent !== undefined && rent !== null && !(Number.isFinite(rent)", "if (rent === Symbol.for(\"never\") && !(Number.isFinite(rent)",
   ["src/areas/core/building/application/create-building.test.ts"]),
]
def git(*a):
  return subprocess.run(["git", *a], cwd=REPO, capture_output=True, text=True).stdout.strip()
os.makedirs(OUT, exist_ok=True)
summary = []
for name, rule, rel, old, new, tests in PLANTS:
  if ONLY and name not in ONLY: continue
  path = os.path.join(REPO, rel)
  src = open(path, encoding="utf8", newline="").read()
  assert src.count(old) == 1, (name, src.count(old))
  open(path, "w", encoding="utf8", newline="").write(src.replace(old, new))
  now = open(path, encoding="utf8", newline="").read()
  landed = old not in now and new in now
  vj = os.path.join(OUT, f"plant-{name}.vitest.json")
  env = dict(os.environ, LEDGER_TOTALS_PG_URL=PG)
  r = subprocess.run(["npx.cmd", "vitest", "run", *tests, "--reporter=json", f"--outputFile={vj}"], cwd=API, env=env, capture_output=True, text=True, timeout=900)
  subprocess.run(["git", "checkout", "--", rel], cwd=REPO)
  ho, hb = git("hash-object", rel), git("rev-parse", f"HEAD:{rel}")
  failed, passed = [], 0
  try:
    j = json.load(open(vj, encoding="utf8"))
    for f in j["testResults"]:
      for a in f["assertionResults"]:
        if a["status"] == "failed": failed.append(a["title"])
    passed = j["numPassedTests"]
  except Exception as e:
    failed = [f"(no vitest JSON: {e})"]
  rec = {"plant": name, "rule": rule, "file": rel, "landed": landed, "vitestExit": r.returncode, "numFailedTests": len(failed), "numPassedTests": passed,
         "failedTests": failed, "reverted": ho == hb, "hashObject": ho, "headBlob": hb, "tests": tests}
  json.dump(rec, open(os.path.join(OUT, f"plant-{name}.json"), "w", encoding="utf8"), indent=2)
  summary.append((name, landed, r.returncode, len(failed), ho == hb))
  print(name, "landed", landed, "exit", r.returncode, "failed", len(failed), "reverted", ho == hb, flush=True)
