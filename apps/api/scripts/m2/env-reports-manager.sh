#!/usr/bin/env bash
# M2 worker `m2-reports-manager` - THIS LANE'S OWN RESOURCES, in one place, SOURCED by a run:
#
#   . apps/api/scripts/m2/env-reports-manager.sh
#   bash apps/api/scripts/m2/run-core-manager.sh            <outdir>   # the migration, twice, measured
#   bash apps/api/scripts/m2/serve-both.sh                  <logdir>   # the two harness sides
#   bash apps/api/scripts/m2/run-comparator-core-manager.sh <outdir>   # one judged pass
#
# The three scripts are the ones earlier lanes made lane-agnostic; this file is the declaration they
# read, so there is no fourth copy of any of them. Nothing here is shared with another worker:
# mongod 27222 (replica set m2rm, dbpath C:/dev/m2-reports-manager-mongo), PostgreSQL database
# m2_reports_manager_pg, harness ports 4711 (MongoDB side) and 4712 (PostgreSQL side).
#
# A MongoDB URL MUST CARRY A DATABASE NAME: with none, Prisma fails every read as
# `Invalid namespace specified: .collection`.
_RM_HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export M2_LANE="m2-reports-manager"
export M2_MODEL_SET="$_RM_HERE/model-set-reports-manager.json"
export M2_MEASURE_TAG="reports-manager"
export M2_PG_DB="m2_reports_manager_pg"
export M2_SOURCE_MONGO_URL="mongodb://127.0.0.1:27017"
export M2_SOURCE_MONGO_DB="sukaan_b23_test"
export M2_MONGO_DB="m2_reports_manager_mongo"
export M2_MONGO_URL="mongodb://127.0.0.1:27222/$M2_MONGO_DB?replicaSet=m2rm&directConnection=true"
export DATABASE_URL_POSTGRES="postgresql://sukaan:sukaan@localhost:5432/$M2_PG_DB"

export HARNESS_LANE="m2-reports-manager"
export M2_MONGO_PORT=4711
export M2_PG_PORT=4712
export M2_MONGO_DB_URL="$M2_MONGO_URL"
export M2_PG_DB_URL="$DATABASE_URL_POSTGRES"
export JWT_SECRET_KEY="m2-reports-manager-harness-jwt-secret-key-not-a-real-one"

export AB_LANE="m2-reports-manager"
export AB_MONGO_BASE="http://127.0.0.1:$M2_MONGO_PORT"
export AB_POSTGRES_BASE="http://127.0.0.1:$M2_PG_PORT"
export AB_MONGO_URL="$M2_MONGO_URL"
export AB_POSTGRES_URL="$DATABASE_URL_POSTGRES"
export DATABASE_URL="$M2_MONGO_URL"
export M2_EXPECTED="$_RM_HERE/expected-differences-reports-manager.json"
