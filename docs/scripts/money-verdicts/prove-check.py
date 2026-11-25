#!/usr/bin/env python3
"""Prove the money-verdict gate catches what it claims to catch.

A guard nobody has seen fail is a guard nobody has seen. Each case plants a fault, asserts the
plant actually landed, runs the gate the way the gate is run, and requires a red verdict - from
the exit code AND from the JSON report, which must agree. A plant that fails to apply is
indistinguishable from a guard that holds, so every case checks its own mutation first.

    python prove-check.py --repo <path to sukaan-api> --ref <git ref>

Exit 0 = every case behaved. Exit 1 = a case did not. Exit 2 = the prover could not run.

The first version of this file planted seven faults and every one of them mutated verdicts.json.
It therefore proved "a verdict removed from the list reddens the gate" - the converse of the gate's
headline claim, which is that a field ADDED TO THE SCHEMA reddens it. A review planted a model on
the schema side and the gate exited 0, because the model-header pattern required exactly one space.
The schema-side plants below exist because of that, and they are the ones that matter.
"""
from __future__ import annotations

import argparse
import copy
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CHECK = os.path.join(HERE, "check.py")
VERDICTS = os.path.join(HERE, "verdicts.json")

ALLOWED = {"MONEY", "RATE", "BASIS_POINTS", "QUANTITY", "GEO", "SPLIT"}


def run_gate(verdicts_path: str, repo: str, ref: str,
             schema_path: str | None = None) -> tuple[int, dict | None]:
    """Run the gate exactly as the gate is run. Returns (exit code, parsed report)."""
    with tempfile.TemporaryDirectory() as tmp:
        report = os.path.join(tmp, "report.json")
        proc = subprocess.run(
            [sys.executable, "-I", CHECK, "--repo", repo, "--ref", ref,
             "--verdicts", verdicts_path, "--report", report]
            # Threaded through so the prover can be pointed at the monorepo, where the schema is at
            # apps/api/prisma/schema.prisma. A prover that can only run against one layout proves
            # the gate on one machine.
            + (["--schema-path", schema_path] if schema_path else []),
            capture_output=True, text=True, encoding="utf-8",
        )
        parsed = None
        if os.path.exists(report):
            with open(report, encoding="utf-8") as fh:
                parsed = json.load(fh)
        return proc.returncode, parsed


def with_verdicts(base: dict, mutate) -> str:
    data = copy.deepcopy(base)
    mutate(data)
    fd, path = tempfile.mkstemp(suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2)
    return path


def make_schema_repo(src_repo: str, ref: str, appended: str,
                     src_schema_path: str | None = None) -> tuple[str, str]:
    """A throwaway git repo holding the real schema plus `appended`, so the gate can be run
    against a schema this list has never seen. Returns (repo path, the schema text written).

    It READS from wherever the source schema actually lives - apps/api/prisma/schema.prisma in the
    monorepo - and always WRITES to prisma/schema.prisma, because the throwaway is its own
    repository with its own layout. So the planted cases run against the gate's DEFAULT path, which
    is what keeps them identical whichever tree the prover was pointed at."""
    text = subprocess.run(
        ["git", "-C", src_repo, "show", f"{ref}:{src_schema_path or 'prisma/schema.prisma'}"],
        capture_output=True, text=True, encoding="utf-8", check=True,
    ).stdout
    tmp = tempfile.mkdtemp(prefix="mv-plant-")
    os.makedirs(os.path.join(tmp, "prisma"))
    written = text + appended
    with open(os.path.join(tmp, "prisma", "schema.prisma"), "w",
              encoding="utf-8", newline="\n") as fh:
        fh.write(written)
    env = {**os.environ, "GIT_AUTHOR_NAME": "plant", "GIT_AUTHOR_EMAIL": "plant@local",
           "GIT_COMMITTER_NAME": "plant", "GIT_COMMITTER_EMAIL": "plant@local"}
    for cmd in (["init", "-q"], ["add", "-A"], ["commit", "-q", "-m", "planted"]):
        subprocess.run(["git", "-C", tmp, *cmd], check=True, capture_output=True, env=env)
    return tmp, written


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", required=True)
    ap.add_argument("--ref", required=True)
    ap.add_argument("--schema-path", default=None,
                    help="apps/api/prisma/schema.prisma in the monorepo")
    args = ap.parse_args()

    if not os.path.exists(CHECK):
        print(f"PROVER CANNOT RUN: no gate at {CHECK}", file=sys.stderr)
        return 2
    if not os.path.exists(VERDICTS):
        print(f"PROVER CANNOT RUN: no verdict file at {VERDICTS}", file=sys.stderr)
        return 2

    with open(VERDICTS, encoding="utf-8") as fh:
        base = json.load(fh)

    failures: list[str] = []
    cases_run = 0

    # ---- baseline: the real list is green, and both channels say so
    code, report = run_gate(VERDICTS, args.repo, args.ref, args.schema_path)
    cases_run += 1
    if report is None:
        failures.append("baseline: the gate wrote no JSON report")
    elif code != 0 or report.get("pass") is not True:
        failures.append(f"baseline: expected green, got exit {code}, pass={report.get('pass')}, "
                        f"problems={report.get('problems')}")
    else:
        print(f"  ok   baseline is green on both channels "
              f"({report['count']} Float, {report['json_count']} Json)")

    # ================= schema-side plants: the gate's actual headline claim =================
    # "Add a Float to the schema and the gate reddens until somebody gives it a verdict."
    for label, header in (
        ("a new model with money columns (one space)", "model PlantedFee {"),
        ("a new model with money columns (two spaces)", "model  PlantedFee {"),
        ("a new model with money columns (a tab)", "model\tPlantedFee {"),
    ):
        appended = f"\n{header}\n  id String @id @default(auto()) @map(\"_id\")\n  feeAmount Float\n  blob Json?\n}}\n"
        repo = None
        try:
            repo, written = make_schema_repo(args.repo, args.ref, appended, args.schema_path)
            cases_run += 1
            # assert the plant landed, in the repo the gate will read
            on_disk = subprocess.run(
                ["git", "-C", repo, "show", "HEAD:prisma/schema.prisma"],
                capture_output=True, text=True, encoding="utf-8", check=True).stdout
            if "PlantedFee" not in on_disk or header not in on_disk:
                failures.append(f"{label}: THE PLANT DID NOT LAND - the result proves nothing")
                continue
            code, report = run_gate(VERDICTS, repo, "HEAD")
            if report is None:
                failures.append(f"{label}: the gate wrote no JSON report")
            elif code == 0:
                failures.append(f"{label}: the gate exited 0 - it cannot see the planted model, "
                                f"so it cannot claim completeness over the schema")
            elif report.get("pass") is not False:
                failures.append(f"{label}: exit {code} but the reporter said "
                                f"pass={report.get('pass')} - they disagree")
            else:
                kinds = {p.get("kind") for p in report["problems"]}
                if not {"unverdicted", "unverdicted_json"} & kinds:
                    failures.append(f"{label}: reddened for the wrong reason - {sorted(kinds)}")
                else:
                    print(f"  ok   reddens on: {label}")
        finally:
            if repo:
                shutil.rmtree(repo, ignore_errors=True)

    # ================= verdict-file plants =================
    first_key = sorted(base["verdicts"])[0]
    split_key = next(k for k, v in base["verdicts"].items() if v["verdict"] == "SPLIT")

    def drop_one(d):
        del d["verdicts"][first_key]

    def add_phantom(d):
        d["verdicts"]["NoSuchModel.noSuchField"] = {"verdict": "MONEY"}

    def bad_verdict(d):
        d["verdicts"][first_key] = {"verdict": "DEFINITELY_NOT_A_VERDICT"}

    def split_without_discriminator(d):
        d["verdicts"][split_key] = {"verdict": "SPLIT"}

    def money_field_as_quantity(d):
        # The review's own demonstration: the general ledger's debit and credit columns filed as
        # stock quantities. The first gate passed this with "problems": [].
        for k in ("JournalLine.debit", "JournalLine.credit", "Invoice.totalAmount",
                  "Unit.monthlyRent", "Account.balance", "PayrollLine.netSalary"):
            d["verdicts"][k] = {"verdict": "QUANTITY"}

    def contradict_comment_without_reason(d):
        d["verdicts"]["UnitType.serviceChargeRate"] = {"verdict": "RATE"}

    def drop_a_json_field(d):
        del d["json_verdicts"]["Invoice.rentPeriods"]

    def json_phantom(d):
        d["json_verdicts"]["NoSuchModel.noSuchBlob"] = {"verdict": "NOT_MONEY", "reason": "x"}

    def bad_json_verdict(d):
        d["json_verdicts"]["Invoice.rentPeriods"] = {"verdict": "NOT_A_JSON_VERDICT", "reason": "x"}

    def json_verdict_without_reason(d):
        d["json_verdicts"]["Invoice.rentPeriods"] = {"verdict": "MONEY_IN_JSON"}

    def json_amount_called_not_money(d):
        # Exactly the wrong verdict a review found: LevyRun.exclusions' own comment ends
        # `amountMinor }`, and it was filed as holding no money with the reason "no amounts".
        d["json_verdicts"]["LevyRun.exclusions"] = {
            "verdict": "NOT_MONEY", "reason": "Exclusion records with reasons and dates; no amounts."}

    cases = [
        ("a field in the schema missing from the verdict file", drop_one,
         lambda d: first_key not in d["verdicts"], "unverdicted"),
        ("a verdict for a field that is not in the schema", add_phantom,
         lambda d: "NoSuchModel.noSuchField" in d["verdicts"], "unknown_field"),
        ("a verdict outside the allowed vocabulary", bad_verdict,
         lambda d: d["verdicts"][first_key]["verdict"] not in ALLOWED, "bad_verdict"),
        ("a SPLIT that does not name its discriminator", split_without_discriminator,
         lambda d: "discriminator" not in d["verdicts"][split_key], "split_without_discriminator"),
        ("money columns filed as stock quantities (the ledger's debit and credit)",
         money_field_as_quantity,
         lambda d: d["verdicts"]["JournalLine.debit"]["verdict"] == "QUANTITY",
         "contradicts_comment_without_reason"),
        ("a verdict contradicting the field's own comment, with no reason given",
         contradict_comment_without_reason,
         lambda d: d["verdicts"]["UnitType.serviceChargeRate"].get("reason") is None,
         "contradicts_comment_without_reason"),
        ("a Json field in the schema with no verdict", drop_a_json_field,
         lambda d: "Invoice.rentPeriods" not in d["json_verdicts"], "unverdicted_json"),
        ("a Json verdict for a field that is not in the schema", json_phantom,
         lambda d: "NoSuchModel.noSuchBlob" in d["json_verdicts"], "unknown_json_field"),
        ("a Json verdict outside the allowed vocabulary", bad_json_verdict,
         lambda d: d["json_verdicts"]["Invoice.rentPeriods"]["verdict"] == "NOT_A_JSON_VERDICT",
         "bad_json_verdict"),
        ("a Json verdict with no reason beside it", json_verdict_without_reason,
         lambda d: d["json_verdicts"]["Invoice.rentPeriods"].get("reason") is None,
         "json_verdict_without_reason"),
        ("a blob whose own comment names an amount, filed as holding no money",
         json_amount_called_not_money,
         lambda d: d["json_verdicts"]["LevyRun.exclusions"]["verdict"] == "NOT_MONEY",
         "json_not_money_but_comment_names_an_amount"),
    ]

    for name, mutate, landed, expected_kind in cases:
        path = with_verdicts(base, mutate)
        cases_run += 1
        try:
            with open(path, encoding="utf-8") as fh:
                planted = json.load(fh)
            if not landed(planted):
                failures.append(f"{name}: THE PLANT DID NOT LAND - the result proves nothing")
                continue
            code, report = run_gate(path, args.repo, args.ref, args.schema_path)
            if report is None:
                failures.append(f"{name}: the gate wrote no JSON report")
                continue
            kinds = {p.get("kind") for p in report.get("problems", [])}
            if code == 0:
                failures.append(f"{name}: the gate exited 0 - it did not catch the plant")
            elif report.get("pass") is not False:
                failures.append(f"{name}: exit {code} but the reporter said "
                                f"pass={report.get('pass')} - they disagree")
            elif expected_kind not in kinds:
                failures.append(f"{name}: reddened for the wrong reason - kinds={sorted(kinds)}, "
                                f"wanted {expected_kind}")
            else:
                print(f"  ok   reddens on: {name}")
        finally:
            os.unlink(path)

    # ================= the cannot-answer contract =================
    # A gate that cannot answer must say so and fail. Exit 2, never 0, and the report must say it.
    # Each case carries its own schema path so that it fails for ITS OWN reason. Left at the
    # default while the prover is pointed at the monorepo, every one of them would exit 2 because
    # the schema path is wrong - still exit 2, still could_not_run, and the assertions would pass
    # while measuring nothing about refs, repos or verdict files.
    for label, repo, ref, verdicts, spath in (
        ("a ref that does not exist", args.repo, "no/such/ref", VERDICTS, args.schema_path),
        ("a repo that does not exist", os.path.join(HERE, "no-such-repo"), "HEAD", VERDICTS, None),
        ("a verdict file that does not exist", args.repo, args.ref,
         os.path.join(HERE, "no-such-verdicts.json"), args.schema_path),
        # The refusal this gate gained on 25 Nov: since the merge there are two places the schema
        # could be, and a gate that cannot tell which must not answer. Without this case the new
        # --schema-path argument would be untested on its failing side, and a wrong path would be
        # free to read as "the schema has no Float fields" - a green from an empty read.
        ("a schema path that does not exist", args.repo, args.ref, VERDICTS,
         "no/such/prisma/schema.prisma"),
    ):
        cases_run += 1
        code, report = run_gate(verdicts, repo, ref, spath)
        if code != 2:
            failures.append(f"cannot answer: {label}: expected exit 2, got {code}")
        elif report is None:
            failures.append(f"cannot answer: {label}: no report written")
        elif report.get("pass") is not False or report.get("could_not_run") is not True:
            failures.append(f"cannot answer: {label}: report says pass={report.get('pass')}, "
                            f"could_not_run={report.get('could_not_run')}")
        else:
            print(f"  ok   exits 2 and says so: {label}")

    print()
    if failures:
        for f in failures:
            print(f"FAIL  {f}")
        print(f"\n{len(failures)} of {cases_run} case(s) failed")
        return 1
    print(f"all {cases_run} cases behaved")
    return 0


if __name__ == "__main__":
    sys.exit(main())
