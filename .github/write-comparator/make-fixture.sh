#!/usr/bin/env bash
# THE OWNER RUNS THIS, on the PC that holds the shared fixture (owner decision, 17 Dec 2026: the fixture is committed
# ENCRYPTED, the owner sets the key). Re-run it whenever sukaan_b23_test changes.
#
#   bash .github/write-comparator/make-fixture.sh [--update-sha] [--check]
#
# --check: steps 1-2 and the encrypt/decrypt round trip with a throwaway key in the temp dir; writes no .enc, creates
#          no key, sets no secret. For proving the script works before the real run.
#
# 1. READS sukaan_b23_test on 127.0.0.1:27017 (and nothing else) into a temp dir outside the repo, with the repo's own
#    read-only dumper, scripts/m2/ejson-backup-database.mjs --dump (this PC has no mongodump). Its format is exactly
#    what the workflow restores with ejson-backup-database.mjs --restore.
# 2. Recomputes fixture/sha256.json from the DUMP's own lines (the algorithm of scripts/m2/sha256-collections.mjs:
#    sha256 over each document's canonical EJSON in _id order) and refuses if it differs from the committed one,
#    unless --update-sha.
# 3. Creates the key once in $HOME/.darify/write-cmp-fixture.key (32 random bytes as hex, mode 600), or reuses it.
#    The key is never printed and never on a command line: openssl reads it with -pass file:, gh from stdin.
# 4. tar.gz piped straight into openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt (no plaintext archive on disk),
#    written to fixture/sukaan_b23_test.tar.gz.enc. The workflow decrypts with the same parameters.
# 5. gh secret set WRITE_CMP_FIXTURE_KEY from the key file on stdin.
# 6. Deletes the temp dump (on every exit). Prints only the .enc size, its sha256, "secret set" and the next step.
set -euo pipefail

UPDATE_SHA=0; CHECK=0
for a in "$@"; do case "$a" in --update-sha) UPDATE_SHA=1 ;; --check) CHECK=1 ;; *) echo "unknown argument: $a" >&2; exit 2 ;; esac; done

REPO_SLUG="Abdimalik-Saed-Elmi/darify-platform"
SRC_URL="mongodb://127.0.0.1:27017"
SRC_DB="sukaan_b23_test"
HERE="$(cd "$(dirname "$0")" && pwd)"
FIX="$HERE/fixture"
ENC="$FIX/sukaan_b23_test.tar.gz.enc"
KEYDIR="$HOME/.darify"
KEY="$KEYDIR/write-cmp-fixture.key"
die() { echo "make-fixture: $*" >&2; exit 2; }

# ---- the tools, before anything is read --------------------------------------------------------------------------
for t in node openssl gh tar; do command -v "$t" > /dev/null 2>&1 || die "$t is not on PATH"; done
openssl enc -aes-256-cbc -pbkdf2 -iter 1 -pass pass:probe -in /dev/null > /dev/null 2>&1 \
  || die "this openssl cannot do aes-256-cbc with -pbkdf2"
gh auth status > /dev/null 2>&1 || die "gh is not logged in"
# The dumper needs the mongodb and bson packages: take it from a tree where both resolve.
DUMPER=""
for tree in "$(cd "$HERE/../.." && pwd)" "${DARIFY_TREE:-/c/dev/darify-platform}"; do
  d="$tree/apps/api/scripts/m2"
  [ -f "$d/ejson-backup-database.mjs" ] || continue
  if (cd "$d" && node --input-type=module -e 'await import("mongodb"); await import("bson");') > /dev/null 2>&1; then DUMPER="$d/ejson-backup-database.mjs"; break; fi
done
[ -n "$DUMPER" ] || die "no checkout with apps/api/node_modules (mongodb, bson) to run ejson-backup-database.mjs; set DARIFY_TREE"
[ -f "$FIX/sha256.json" ] || [ "$UPDATE_SHA" = 1 ] || die "$FIX/sha256.json is missing (pass --update-sha to create it)"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
case "$TMP" in "$HERE"*|"$(cd "$HERE/../.." && pwd)"*) die "the temp dir is inside the repo" ;; esac

# ---- 1. the dump (read only) --------------------------------------------------------------------------------------
node "$DUMPER" --dump "$SRC_URL" "$SRC_DB" "$TMP/$SRC_DB" > "$TMP/dump.log" 2>&1 \
  || { tail -5 "$TMP/dump.log" >&2; die "the dump of $SRC_DB failed"; }

# ---- 2. sha256 per collection, from the dump ----------------------------------------------------------------------
node - "$TMP/$SRC_DB" "$TMP/sha256.json" <<'EOF'
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const [dir, out] = process.argv.slice(2);
const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const names = Object.keys(m.collections).sort();
const collection = {};
for (const n of names) {
  const text = fs.readFileSync(path.join(dir, m.collections[n].file), "utf8");
  const lines = text ? text.replace(/\n$/, "").split("\n") : [];
  if (lines.length !== m.collections[n].documents) { console.error(`${n}: ${lines.length} lines, manifest says ${m.collections[n].documents}`); process.exit(2); }
  const h = crypto.createHash("sha256");
  for (const l of lines) h.update(l);
  collection[n] = { documents: lines.length, sha256: h.digest("hex") };
}
fs.writeFileSync(out, JSON.stringify({ verdict: "CHECKSUMS TAKEN", db: m.db, collections: names.length, collection }, null, 1));
EOF
if [ "$UPDATE_SHA" = 1 ]; then
  mkdir -p "$FIX"; cp "$TMP/sha256.json" "$FIX/sha256.json"
else
  node -e '
    const a = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).collection;
    const b = JSON.parse(require("fs").readFileSync(process.argv[2], "utf8")).collection;
    const k = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    const bad = k.filter((n) => JSON.stringify(a[n]) !== JSON.stringify(b[n]));
    if (bad.length) { console.error("the fixture differs from fixture/sha256.json in: " + bad.join(", ") + " (re-run with --update-sha if that is intended)"); process.exit(1); }' \
    "$TMP/sha256.json" "$FIX/sha256.json" || exit 1
fi

# ---- 3. the key (created once, never printed) ---------------------------------------------------------------------
if [ "$CHECK" = 1 ]; then KEYDIR="$TMP/key"; KEY="$KEYDIR/write-cmp-fixture.key"; ENC="$TMP/check.enc"; fi
if [ ! -s "$KEY" ]; then
  mkdir -p "$KEYDIR"; chmod 700 "$KEYDIR" 2> /dev/null || true
  ( umask 077; openssl rand -hex 32 | tr -d '\r\n' > "$KEY" )
fi
chmod 600 "$KEY" 2> /dev/null || true
[ "$(tr -d '\r\n' < "$KEY" | wc -c)" -eq 64 ] || die "$KEY is not 64 hex characters"

# ---- 4. archive and encrypt in one pipe -----------------------------------------------------------------------------
mkdir -p "$FIX"
# openssl reads the key from a file named RELATIVE to the key's own directory: no key, and no path for Git Bash to
# rewrite, on the command line.
enc() { (cd "$KEYDIR" && openssl enc "$@" -aes-256-cbc -pbkdf2 -iter 200000 -pass file:write-cmp-fixture.key); }
tar -czf - -C "$TMP" "$SRC_DB" | enc -salt -out "$ENC.part"
# Prove the round trip before it replaces anything: decrypt, unpack, and the sha256 of every collection again.
mkdir -p "$TMP/back"
enc -d -in "$ENC.part" | tar -xzf - -C "$TMP/back" || { rm -f "$ENC.part"; die "the encrypted archive did not decrypt"; }
cmp -s "$TMP/back/$SRC_DB/manifest.json" "$TMP/$SRC_DB/manifest.json" && diff -rq "$TMP/back/$SRC_DB" "$TMP/$SRC_DB" > /dev/null \
  || { rm -f "$ENC.part"; die "the encrypted archive did not decrypt back to the dump"; }
mv -f "$ENC.part" "$ENC"
if [ "$CHECK" = 1 ]; then
  echo "check: dump, sha256 ($(node -p 'require(process.argv[1]).collections' "$TMP/sha256.json") collections, equal to fixture/sha256.json) and encrypt round trip OK, $(wc -c < "$ENC" | tr -d ' ') bytes; nothing written, no secret set"
  exit 0
fi

# ---- 5. the secret, from stdin --------------------------------------------------------------------------------------
gh secret set WRITE_CMP_FIXTURE_KEY -R "$REPO_SLUG" < "$KEY" > /dev/null

# ---- 6. what is printed ---------------------------------------------------------------------------------------------
echo "fixture/sukaan_b23_test.tar.gz.enc: $(wc -c < "$ENC" | tr -d ' ') bytes, sha256 $(sha256sum "$ENC" | cut -d' ' -f1)"
echo "secret set"
echo "next: tell Claude the fixture is ready"
