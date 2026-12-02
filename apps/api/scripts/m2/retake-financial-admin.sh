#!/usr/bin/env bash
# M2 ticket 66 - THE m2-financial-admin LANE, FROM NOTHING, ported from origin/m2-financial-admin-hygiene-1126 (43cb50c4).
# A MONEY LANE: the money gate, and the moneytables step with its exact command recorded.
#
# What is this lane's own, byte-for-byte from that branch (git hash-object, checked at port time):
#   model-set-financial-admin.json, expected-differences-financial-admin.json (the declarations, copied forward), its rules and
#   lane definition under ../ab-comparator/, and migrate-financial-admin.mjs = that branch's migrate-core-manager.mjs
#   PLUS two marked ticket-66 changes: main's ticket-53 Mongo-client line, and the opt-in embedded-id
#   rewrite (P66_EMBEDDED_IDS = embedded-ids-financial-admin.json).
# The body is retake-port66-lane.sh (steps, verdicts, resources: see there).
#
#   bash apps/api/scripts/m2/retake-financial-admin.sh <outdir> [step ...]
P66_SHORT=financial-admin P66_LANE=m2-financial-admin P66_MONEY=1   exec bash "$(cd "$(dirname "$0")" && pwd)/retake-port66-lane.sh" "$@"
