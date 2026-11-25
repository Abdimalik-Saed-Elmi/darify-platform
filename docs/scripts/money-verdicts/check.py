#!/usr/bin/env python3
"""Gate: the money-verdict list must cover the schema exactly, and justify itself.

Ticket 07 produces one verdict per Float field and per Json field. This keeps that list true: add
a field to the schema and the gate reddens until somebody gives it a verdict. That is the
completeness claim measured rather than asserted.

It judges from its own JSON report and from its exit code, and the two always agree.

    python check.py --repo <path to sukaan-api> --ref <git ref> [--verdicts F] [--report F]

Exit 0 = the list is complete and justified. Exit 1 = it is not. Exit 2 = the gate could not run,
which is a failure and never a pass.

WHAT THIS GATE DOES AND DOES NOT PROVE. It proves coverage, vocabulary, and that a judgement which
a reader would question carries a written reason. **It cannot prove a verdict is right** - that is
what the independent review is for, and a review found two wrong verdicts and two wrong scales
that this gate was green through. Three rules below exist because of that review:
  - the money-word test reads the field's NAME as well as its comment. Reading only the comment
    reached 29 of 169 fields, and `JournalLine.debit` could be filed as a stock quantity with both
    channels reporting pass.
  - a Json field whose own comment names an amount cannot be filed as holding no money. That is
    the rule that would have caught `LevyRun.exclusions`, whose comment ends `amountMinor }` and
    which was filed NOT_MONEY with the reason "no amounts".
  - every Json verdict carries a reason, because what is inside a blob is invisible from the schema.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))

ALLOWED = ("MONEY", "RATE", "BASIS_POINTS", "QUANTITY", "GEO", "SPLIT")
JSON_ALLOWED = ("MONEY_IN_JSON", "MONEY_KEPT_VERBATIM", "ALREADY_MINOR_UNITS", "NOT_MONEY")

# Words that say a field holds currency. Checked against the field's NAME and its doc comment.
# "amount" and "total" are the commonest money words in this schema and were both missing.
MONEY_WORDS = (
    "money", "charge", "price", "cost", "fee", "paid", "balance", "owed", "salary",
    "deposit", "rent", "discount", "invoice", "amount", "total", "debit", "credit",
    "subtotal", "value", "rate", "payment", "refund", "levy",
)

# Tokens that, in a Json field's own comment, say the blob holds an amount. A NOT_MONEY verdict
# against one of these is a contradiction, not something a reason can excuse.
JSON_AMOUNT_TOKENS = ("amountminor", "amount", "minor", "price", "cost", "total",
                      "balance", "debit", "credit")

# `schema_path` is in here because a verdict about "the schema" is a verdict about ONE FILE, and
# since the merge there are two files it could be: prisma/schema.prisma in the old api repository and
# apps/api/prisma/schema.prisma in the monorepo. A report that names its ref but not its path does
# not say what it measured.
REPORT_KEYS = ("pass", "could_not_run", "detail", "ref", "sha", "schema_path", "schema_fields",
               "count", "tally", "schema_json_fields", "json_count", "json_tally", "problems")


def blank_report() -> dict:
    """Every report has the same keys, so a CI step reading one never raises on another."""
    return {
        "pass": False, "could_not_run": False, "detail": None,
        "ref": None, "sha": None, "schema_path": None,
        "schema_fields": 0, "count": 0, "tally": {k: 0 for k in ALLOWED},
        "schema_json_fields": 0, "json_count": 0, "json_tally": {k: 0 for k in JSON_ALLOWED},
        "problems": [],
    }


def emit(report_path: str | None, payload: dict) -> None:
    assert set(payload) == set(REPORT_KEYS), "every report carries the same keys"
    text = json.dumps(payload, indent=2)
    if report_path:
        with open(report_path, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text + "\n")
    else:
        print(text)


def die(report_path: str | None, detail: str, schema_path: str | None = None) -> int:
    """A gate that cannot answer says so and fails. Never exits 0, never exits silently."""
    payload = blank_report()
    payload["could_not_run"] = True
    payload["detail"] = detail
    payload["schema_path"] = schema_path
    payload["problems"] = [{"kind": "could_not_run", "detail": detail}]
    emit(report_path, payload)
    print(f"GATE COULD NOT RUN: {detail}", file=sys.stderr)
    return 2


def tokens(name: str, comment: str) -> set[str]:
    """Whole words, with camelCase split. Substring matching found "rent" in "currentReading"."""
    split = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", name)
    return {t for t in re.split(r"[^A-Za-z]+", f"{split} {comment}".lower()) if t}


def money_signal(name: str, comment: str) -> list[str]:
    found = tokens(name, comment)
    return [w for w in MONEY_WORDS if w in found]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", required=True)
    ap.add_argument("--ref", required=True)
    ap.add_argument("--verdicts", default=os.path.join(HERE, "verdicts.json"))
    ap.add_argument("--report")
    # Threaded through to the extractor, not resolved here: one place decides where the schema is,
    # and the report carries the answer so a reader can see WHICH schema the verdict is about.
    ap.add_argument(
        "--schema-path",
        default=None,
        help="the schema's path inside the repository; apps/api/prisma/schema.prisma in the monorepo",
    )
    args = ap.parse_args()

    extract = os.path.join(HERE, "extract.py")
    if not os.path.exists(extract):
        return die(args.report, f"no extractor at {extract}")
    if not os.path.exists(args.verdicts):
        return die(args.report, f"no verdict file at {args.verdicts}")

    try:
        raw = subprocess.run(
            [sys.executable, "-I", extract, "--repo", args.repo, "--ref", args.ref]
            + (["--schema-path", args.schema_path] if args.schema_path else []),
            capture_output=True, text=True, encoding="utf-8", check=True,
        ).stdout
        extracted = json.loads(raw)
    except (subprocess.CalledProcessError, json.JSONDecodeError) as exc:
        detail = ""
        if isinstance(exc, subprocess.CalledProcessError):
            detail = (exc.stderr or "").strip().splitlines()
            detail = f" - {detail[-1]}" if detail else ""
        return die(
            args.report,
            f"could not read the schema at {args.ref}"
            f"{' (' + args.schema_path + ')' if args.schema_path else ''}: {exc}{detail}",
        )

    try:
        with open(args.verdicts, encoding="utf-8") as fh:
            doc = json.load(fh)
        verdicts = doc["verdicts"]
        json_verdicts = doc["json_verdicts"]
    except (json.JSONDecodeError, KeyError, OSError) as exc:
        return die(args.report, f"could not read the verdict file: {exc}")

    fields = {f"{f['model']}.{f['field']}": f for f in extracted["fields"]}
    json_fields = {f"{f['model']}.{f['field']}": f for f in extracted["json_fields"]}
    problems: list[dict] = []

    for key in sorted(set(fields) - set(verdicts)):
        problems.append({"kind": "unverdicted", "key": key,
                         "detail": "in the schema, absent from the verdict list"})
    for key in sorted(set(verdicts) - set(fields)):
        problems.append({"kind": "unknown_field", "key": key,
                         "detail": f"in the verdict list, absent from the schema at {args.ref}"})

    for key in sorted(set(verdicts) & set(fields)):
        entry = verdicts[key]
        verdict = entry.get("verdict")
        if verdict not in ALLOWED:
            problems.append({"kind": "bad_verdict", "key": key,
                             "detail": f"{verdict!r} is not one of {', '.join(ALLOWED)}"})
            continue
        if verdict == "SPLIT" and not entry.get("discriminator"):
            problems.append({"kind": "split_without_discriminator", "key": key,
                             "detail": "a SPLIT must name the sibling column that decides its meaning"})
        if verdict not in ("MONEY", "SPLIT") and not entry.get("reason"):
            hit = money_signal(fields[key]["field"], " ".join(fields[key].get("comments", [])))
            if hit:
                problems.append({
                    "kind": "contradicts_comment_without_reason", "key": key,
                    "detail": f"verdict {verdict} but the field's name or comment says "
                              f"{'/'.join(hit)}; give a reason or change the verdict",
                })

    for key in sorted(json_fields - set(json_verdicts) if isinstance(json_fields, set)
                      else set(json_fields) - set(json_verdicts)):
        problems.append({"kind": "unverdicted_json", "key": key,
                         "detail": "a Json field in the schema with no verdict; money hides in a blob"})
    for key in sorted(set(json_verdicts) - set(json_fields)):
        problems.append({"kind": "unknown_json_field", "key": key,
                         "detail": f"in the verdict list, absent from the schema at {args.ref}"})

    for key in sorted(set(json_verdicts) & set(json_fields)):
        entry = json_verdicts[key]
        verdict = entry.get("verdict")
        if verdict not in JSON_ALLOWED:
            problems.append({"kind": "bad_json_verdict", "key": key,
                             "detail": f"{verdict!r} is not one of {', '.join(JSON_ALLOWED)}"})
            continue
        if not entry.get("reason"):
            problems.append({"kind": "json_verdict_without_reason", "key": key,
                             "detail": "what is inside a blob is invisible from the schema; say why"})
        comment = " ".join(json_fields[key].get("comments", []))
        if verdict == "NOT_MONEY" and comment.strip():
            found = tokens(json_fields[key]["field"], comment)
            hit = [t for t in JSON_AMOUNT_TOKENS if t in found]
            if hit:
                problems.append({
                    "kind": "json_not_money_but_comment_names_an_amount", "key": key,
                    "detail": f"filed as holding no money, but its own comment says "
                              f"{'/'.join(hit)}; a reason cannot excuse this",
                })

    tally = Counter(v.get("verdict") for v in verdicts.values())
    json_tally = Counter(v.get("verdict") for v in json_verdicts.values())
    ok = not problems

    payload = blank_report()
    payload.update({
        "pass": ok,
        "ref": extracted["ref"],
        "sha": extracted["sha"],
        # taken from the extractor, not from this script's own argument: the report names the path
        # that was actually read, which is the only one worth reporting.
        "schema_path": extracted.get("schema_path"),
        "schema_fields": len(fields),
        "count": len(verdicts),
        "tally": {k: tally[k] for k in ALLOWED},
        "schema_json_fields": len(json_fields),
        "json_count": len(json_verdicts),
        "json_tally": {k: json_tally[k] for k in JSON_ALLOWED},
        "problems": problems,
    })
    emit(args.report, payload)

    if ok:
        print(f"PASS  {len(verdicts)} verdicts cover {len(fields)} Float fields "
              f"and {len(json_verdicts)} cover {len(json_fields)} Json fields "
              f"at {extracted['sha'][:12]}", file=sys.stderr)
        return 0

    print(f"FAIL  {len(problems)} problem(s) at {extracted['sha'][:12]}", file=sys.stderr)
    for p in problems:
        print(f"      [{p['kind']}] {p.get('key', '')}: {p['detail']}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
