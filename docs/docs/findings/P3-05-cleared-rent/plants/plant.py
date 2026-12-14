# P3-5 (#170) plant runner, a copy of ../../P3-04-unit-audit-tx/plants/plant.py: apply one edit, assert it LANDED, run
# the named tests (vitest JSON), revert with `git checkout -- <file>`, and compare `git hash-object <file>` with
# `git rev-parse HEAD:<file>`. Each plant puts ONE door back where Express had it: a cleared Rent read as 0.
import json, os, subprocess, sys
API = "C:/dev/w155/apps/api"
REPO = "C:/dev/w155"
OUT = sys.argv[1]
ONLY = sys.argv[2:]
PG = "postgresql://sukaan:sukaan@localhost:5432/p3_170_scratch"
VAL = "apps/api/src/validation/admin/building/BuildingValidation.ts"
PLANTS = [
  ("unit-rent-cleared-reads-as-zero", "#170: a Unit's cleared Rent (\"\") read as 0 on create, bulk create and PUT (Express)",
   VAL,
   "const clearedRentIsNull = (v: unknown) => (v === \"\" ? null : v);\n",
   "const clearedRentIsNull = (v: unknown) => v;\n",
   ["src/areas/core/unit/unit-rulings.postgres.test.ts", "src/validation/admin/building/BuildingValidation.strict-money.test.ts"]),
  ("default-rent-cleared-reads-as-zero", "#170: POST /buildings' cleared default rent (\"\" or null) read as 0 (Express)",
   VAL,
   "z.preprocess((v) => (v === \"\" || v === null ? undefined : v), z.coerce.number().min(0, \"A default rent cannot be negative\").optional())",
   "z.preprocess((v) => v, z.coerce.number().min(0, \"A default rent cannot be negative\").optional())",
   ["src/areas/core/building/application/create-building.test.ts", "src/validation/admin/building/BuildingValidation.strict-money.test.ts"]),
]
def git(*a):
  return subprocess.run(["git", *a], cwd=REPO, capture_output=True, text=True).stdout.strip()
os.makedirs(OUT, exist_ok=True)
for name, rule, rel, old, new, tests in PLANTS:
  if ONLY and name not in ONLY: continue
  path = os.path.join(REPO, rel)
  src = open(path, encoding="utf8", newline="").read()
  if "\r\n" in src: old, new = old.replace("\n", "\r\n"), new.replace("\n", "\r\n")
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
         "failedTests": failed, "reverted": ho == hb, "hashObject": ho, "headBlob": hb, "tests": tests, "head": git("rev-parse", "HEAD")}
  json.dump(rec, open(os.path.join(OUT, f"plant-{name}.json"), "w", encoding="utf8"), indent=2)
  print(name, "landed", landed, "exit", r.returncode, "failed", len(failed), "reverted", ho == hb, flush=True)
