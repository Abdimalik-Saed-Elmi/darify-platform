#!/usr/bin/env bash
# M2 ticket 66 - THE m2-hrm-branches LANE, FROM NOTHING, ported from origin/m2-hrm-branches (dd2d600b).
# Not one of the ticket's money lanes: the money gate runs (every Float carried needs a verdict); moneytables does not.
#
# What is this lane's own, byte-for-byte from that branch (git hash-object, checked at port time):
#   model-set-hrm-branches.json, expected-differences-hrm-branches.json (the declarations, copied forward), its rules and
#   lane definition under ../ab-comparator/, and migrate-hrm-branches.mjs = that branch's migrate-core-manager.mjs
#   PLUS two marked ticket-66 changes: main's ticket-53 Mongo-client line, and the opt-in embedded-id
#   rewrite (P66_EMBEDDED_IDS = embedded-ids-hrm-branches.json).
# The body is retake-port66-lane.sh (steps, verdicts, resources: see there).
#
#   RETAKE_LANE=m2-hrm-branches-module|m2-hrm-branches-rest bash apps/api/scripts/m2/retake-hrm-branches.sh <outdir> [step ...]
# #121: m2-hrm-branches is SPLIT (scripts/postgres-boot/lanes/): m2-hrm-branches-module mounts the buildings/core module's
# routers and nothing else, m2-hrm-branches-rest the rest. A from-nothing retake takes ONE half, named by
# RETAKE_LANE; the declarations file is the old lane's, and the comparator sets aside the other half's.
case "${RETAKE_LANE:-}" in
  m2-hrm-branches-module|m2-hrm-branches-rest) ;;
  *) printf '%s\n' "RETAKE-HRM-BRANCHES-CANNOT-ANSWER: set RETAKE_LANE=m2-hrm-branches-module or m2-hrm-branches-rest (#121 split m2-hrm-branches; got '${RETAKE_LANE:-}')" >&2; exit 2 ;;
esac
P66_SHORT=hrm-branches P66_LANE="$RETAKE_LANE" P66_MONEY=0   exec bash "$(cd "$(dirname "$0")" && pwd)/retake-port66-lane.sh" "$@"
