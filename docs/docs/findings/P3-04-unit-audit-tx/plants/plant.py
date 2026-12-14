# P3-4 (#171) plant runner, a copy of ../../P3-03-unit-rulings/plants/plant.py: apply one edit, assert it LANDED, run
# the named tests (vitest JSON), revert with `git checkout -- <file>`, and compare `git hash-object <file>` with
# `git rev-parse HEAD:<file>`. Each plant puts ONE path's audit row back where Express wrote it: after the write's
# transaction has committed, in a transaction of its own.
import json, os, subprocess, sys
API = "C:/dev/w155/apps/api"
REPO = "C:/dev/w155"
OUT = sys.argv[1]
ONLY = sys.argv[2:]
PG = "postgresql://sukaan:sukaan@localhost:5432/p3_171_scratch"
TESTS = ["src/areas/core/unit/unit-rulings.postgres.test.ts", "src/gateway/units-handover.test.ts", "src/areas/core/unit/application/unit-services.test.ts"]
PLANTS = [
  ("create-audit-after-the-transaction", "#171: a create's audit row written after its transaction commits (Express)",
   "apps/api/src/areas/core/unit/application/create-units.ts",
   "        await tx.audit.unitCreated(unit, buildingId, ctx);\n        return unit;\n      });\n",
   "        return unit;\n      }).then(async (unit) => (await this.transactions.run((after) => after.audit.unitCreated(unit, buildingId, ctx)), unit));\n",
   TESTS),
  ("bulk-audit-after-the-transaction", "#171: a bulk create's one audit row written after its transaction commits (Express)",
   "apps/api/src/areas/core/unit/application/create-units.ts",
   "        await tx.audit.unitsBulkCreated(rows, skipped, buildingId, ctx);\n        return rows;\n      });\n",
   "        return rows;\n      });\n      await this.transactions.run((after) => after.audit.unitsBulkCreated(created, skipped, buildingId, ctx));\n",
   TESTS),
  ("delete-audit-after-the-transaction", "#171: a delete's audit row written after the mark commits (Express)",
   "apps/api/src/areas/core/unit/application/edit-units.ts",
   "      await tx.audit.unitDeleted(existing, unitId, buildingId, ctx);\n    });\n",
   "    });\n    await this.transactions.run((after) => after.audit.unitDeleted(existing, unitId, buildingId, ctx));\n",
   TESTS),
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
