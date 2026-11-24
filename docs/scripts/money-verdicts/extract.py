#!/usr/bin/env python3
"""Extract every Float field and every Json field from a Prisma schema, with their doc comments.

Ticket 07 (.scratch/stack-migration/issues/07-money-verdict-list-169-fields.md) needs one verdict
per field, and the standing rule is that a number in a report is copied from an artifact. This is
that artifact's producer: it reads the schema at a named git ref so the list is reproducible, and
it carries each field's own doc comments across, because a field's name decides nothing -
`UnitType.serviceChargeRate` is called a rate and its comment says it is money.

Usage:
    python extract.py --repo <path> --ref <git ref>        # read the schema from a ref
    python extract.py --schema <path to schema.prisma>     # read a file directly

Writes JSON to stdout: the Float fields under "fields", the Json fields under "json_fields", each
entry {model, field, optional, comments}.

Three things here were wrong in the first version and are fixed, each because a review found it:

1. `git show` ran without `encoding="utf-8"`, so git's UTF-8 was decoded with the machine's locale
   and comments containing a multiplication sign or a sigma came out as mojibake. That makes the
   output machine-dependent, which ADR-053 forbids of anything a gate reads.
2. The model header pattern required exactly one space before the brace, so `model  Foo {` - valid
   Prisma - was invisible, and every field in it went unverdicted AND unreported. A gate that
   cannot see a model cannot claim completeness over the schema.
3. The comment pattern matched `//`, so a section banner such as `// ----- brief 17 -----` was
   carried across as documentation; and it did not match `/** ... */` at all, so the one field
   whose comment names its own money polymorphism - UnitFeeSettings.additionalFees - reported no
   comment. A blank line also failed to end a comment block.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys

SCHEMA_PATH = "prisma/schema.prisma"

# Tolerate any whitespace between `model`, the name and the brace: `model  Foo {` is valid Prisma.
MODEL_RE = re.compile(r"^model[ \t]+(\w+)[ \t]*\{(.*?)^\}", re.S | re.M)
# `Float` / `Float?`, but not `Float[]` - a list is not a scalar and must not be reported as one.
FLOAT_RE = re.compile(r"^[ \t]*(\w+)[ \t]+Float(\?)?[ \t]*(?!\[)(?:$|[ \t@/])")
JSON_RE = re.compile(r"^[ \t]*(\w+)[ \t]+Json(\?)?[ \t]*(?!\[)(?:$|[ \t@/])")
# A doc comment is `///`. A bare `//` is a section banner, not documentation.
DOC_RE = re.compile(r"^[ \t]*///[ \t]?(.*)$")
PLAIN_COMMENT_RE = re.compile(r"^[ \t]*//(?!/)")
BLOCK_OPEN_RE = re.compile(r"^[ \t]*/\*\*?[ \t]?(.*)$")
BLOCK_LINE_RE = re.compile(r"^[ \t]*\*(?!/)[ \t]?(.*)$")
BLOCK_CLOSE_RE = re.compile(r"^[ \t]*\*?\*/[ \t]*(.*)$")


def schema_from_ref(repo: str, ref: str) -> tuple[str, str]:
    """Return (schema text, resolved sha). Fails loudly rather than guessing.

    `encoding="utf-8"` on both calls, not the machine's locale: the schema is UTF-8 and the output
    of this script must be the same on every machine.
    """
    sha = subprocess.run(
        ["git", "-C", repo, "rev-parse", ref],
        capture_output=True, text=True, encoding="utf-8", check=True,
    ).stdout.strip()
    text = subprocess.run(
        ["git", "-C", repo, "show", f"{ref}:{SCHEMA_PATH}"],
        capture_output=True, text=True, encoding="utf-8", check=True,
    ).stdout
    return text, sha


def extract(text: str, pattern: re.Pattern) -> list[dict]:
    """Every matching field in declaration order, with the doc comments directly above it."""
    out: list[dict] = []
    for model, body in MODEL_RE.findall(text):
        pending: list[str] = []
        in_block = False
        for line in body.splitlines():
            if in_block:
                close = BLOCK_CLOSE_RE.match(line)
                if close:
                    in_block = False
                    if close.group(1).strip():
                        pending.append(close.group(1).strip())
                    continue
                cont = BLOCK_LINE_RE.match(line)
                pending.append((cont.group(1) if cont else line).strip())
                continue

            block = BLOCK_OPEN_RE.match(line)
            if block and not BLOCK_CLOSE_RE.match(line):
                in_block = True
                if block.group(1).strip():
                    pending.append(block.group(1).strip())
                continue

            doc = DOC_RE.match(line)
            if doc:
                pending.append(doc.group(1).rstrip())
                continue

            field = pattern.match(line)
            if field:
                out.append({
                    "model": model,
                    "field": field.group(1),
                    "optional": bool(field.group(2)),
                    "comments": [c for c in pending if c],
                })
                pending = []
                continue

            # A banner, a blank line, or any other declaration ends the comment block: a comment
            # separated from a field by one of those is not that field's documentation.
            if not line.strip() or PLAIN_COMMENT_RE.match(line) or line.strip():
                pending = []
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo")
    ap.add_argument("--ref")
    ap.add_argument("--schema")
    args = ap.parse_args()

    if args.schema:
        with open(args.schema, encoding="utf-8") as fh:
            text = fh.read()
        ref, sha = args.schema, ""
    elif args.repo and args.ref:
        text, sha = schema_from_ref(args.repo, args.ref)
        ref = args.ref
    else:
        print("give either --schema, or both --repo and --ref", file=sys.stderr)
        return 2

    fields = extract(text, FLOAT_RE)
    json_fields = extract(text, JSON_RE)
    payload = {
        "ref": ref, "sha": sha,
        "count": len(fields), "fields": fields,
        "json_count": len(json_fields), "json_fields": json_fields,
    }
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(payload, sys.stdout, indent=2, ensure_ascii=False)
    print()
    return 0


if __name__ == "__main__":
    sys.exit(main())
