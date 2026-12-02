#!/usr/bin/env bash
# M2 ticket 66 - THE m2-admin-reports LANE, FROM NOTHING, ported from origin/m2-reports-admin (a4585f77).
# Not one of the ticket's money lanes: the money gate runs (every Float carried needs a verdict); moneytables does not.
#
# What is this lane's own, byte-for-byte from that branch (git hash-object, checked at port time):
#   model-set-admin-reports.json, expected-differences-admin-reports.json (the declarations, copied forward), its rules and
#   lane definition under ../ab-comparator/, and migrate-admin-reports.mjs = that branch's migrate-core-manager.mjs
#   PLUS two marked ticket-66 changes: main's ticket-53 Mongo-client line, and the opt-in embedded-id
#   rewrite (P66_EMBEDDED_IDS = embedded-ids-admin-reports.json).
# The body is retake-port66-lane.sh (steps, verdicts, resources: see there).
#
#   bash apps/api/scripts/m2/retake-admin-reports.sh <outdir> [step ...]
P66_SHORT=admin-reports P66_LANE=m2-admin-reports P66_MONEY=0   exec bash "$(cd "$(dirname "$0")" && pwd)/retake-port66-lane.sh" "$@"
