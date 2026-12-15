# P3-6 (#168 item 2) plant runner, a copy of ../../P3-05-cleared-rent/plants/plant.py: apply one edit, assert it
# LANDED, run the named tests (vitest JSON), revert with `git checkout -- <file>`, and compare `git hash-object <file>`
# with `git rev-parse HEAD:<file>`. Each plant takes ONE half of the change back out.
import json, os, subprocess, sys
API = "C:/dev/w168/apps/api"
REPO = "C:/dev/w168"
OUT = sys.argv[1]
ONLY = sys.argv[2:]
PG = "postgresql://sukaan:sukaan@localhost:5432/p3_168_scratch"
VAL = "apps/api/src/validation/admin/unit-type/UnitTypeValidation.ts"
DOM = "apps/api/src/areas/core/unit-type/domain/unit-type.ts"
T = ["src/validation/admin/unit-type/strict-money-bound.test.ts", "src/areas/core/unit-type/unit-type-rulings.postgres.test.ts"]
PLANTS = [
  ("helper-bound-removed", "#168 item 2: the request schemas accept above 999,999,999.99 again", VAL,
   "    else if (typeof parsed.data === \"number\" && parsed.data > STRICT_MONEY_MAX) ctx.issues.push({ code: \"custom\", message: STRICT_MONEY_TOO_LARGE, input: raw });\n",
   "", T),
  ("helper-minus-zero-kept", "#168 item 2: the request schemas hand a JSON -0 on as -0 again", VAL,
   "    if (Object.is(raw, -0)) return 0;\n", "", T),
  ("domain-rate-bound-removed", "#168 item 2: the unit type's domain rule accepts above the bound again", DOM,
   "  if (v > UNIT_TYPE_RATE_MAX) throw new UnitTypeRuleError(\"BAD_RATE\", UNIT_TYPE_RATE_TOO_LARGE);\n", "", T),
  ("domain-rate-minus-zero-kept", "#168 item 2: the unit type's domain rule stores -0 again", DOM,
   "  return v === 0 ? 0 : v;\n", "  return v;\n", T),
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
