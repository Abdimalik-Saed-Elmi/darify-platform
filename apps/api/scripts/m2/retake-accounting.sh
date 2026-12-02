#!/usr/bin/env bash
# M2 ticket 66 - THE m2-accounting LANE, FROM NOTHING, ported from origin/m2-accounting-hygiene-1126
# (8044d740): the 27 read routes of admin/accounting (17), admin/expenses (5), manager/expenses (5).
# A MONEY LANE: the money gate, and the moneytables step with its exact command recorded.
#
# What is this lane's own, byte-for-byte from that branch (git hash-object = the branch blob):
#   model-set-accounting.json             8c6a0e96  (branch scripts/m2/model-set-accounting.json)
#   migrate-accounting.mjs                b3b48675  (branch scripts/m2/migrate-core-manager.mjs) PLUS ONE LINE:
#                                         main's ticket-53 Mongo-client resolution (require("@prisma/client"));
#                                         without it the loader cannot find the pnpm-generated client
#                                         (M2-accounting-port66-1202/00-loader-attempt/08-load1.log)
#   expected-differences-accounting.json  51c68d38  (the declarations, copied forward unchanged)
#   difference-reasons-accounting.json    79f1aa44
#   ../ab-comparator/rules-accounting.ts  46d6c000
# The body is retake-port66-lane.sh (steps, verdicts, resources: see there).
#
#   bash apps/api/scripts/m2/retake-accounting.sh <outdir> [step ...]
P66_SHORT=accounting P66_LANE=m2-accounting P66_MONEY=1 \
  exec bash "$(cd "$(dirname "$0")" && pwd)/retake-port66-lane.sh" "$@"
