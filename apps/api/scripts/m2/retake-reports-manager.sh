#!/usr/bin/env bash
# M2 ticket 66 - THE m2-reports-manager LANE, FROM NOTHING, ported from origin/m2-reports-manager (1653688e).
# Not one of the ticket's money lanes: the money gate runs (every Float carried needs a verdict); moneytables does not.
#
# What is this lane's own, byte-for-byte from that branch (git hash-object, checked at port time):
#   model-set-reports-manager.json, expected-differences-reports-manager.json (the declarations, copied forward), its rules and
#   lane definition under ../ab-comparator/, and migrate-reports-manager.mjs = that branch's migrate-core-manager.mjs
#   PLUS two marked ticket-66 changes: main's ticket-53 Mongo-client line, and the opt-in embedded-id
#   rewrite (P66_EMBEDDED_IDS = embedded-ids-reports-manager.json).
# The body is retake-port66-lane.sh (steps, verdicts, resources: see there).
#
#   bash apps/api/scripts/m2/retake-reports-manager.sh <outdir> [step ...]
P66_SHORT=reports-manager P66_LANE=m2-reports-manager P66_MONEY=0   exec bash "$(cd "$(dirname "$0")" && pwd)/retake-port66-lane.sh" "$@"
