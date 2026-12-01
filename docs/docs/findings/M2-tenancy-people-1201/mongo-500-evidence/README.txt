THE FIVE PARKED MANAGER ROUTES: MongoDB itself answers them 500. Two artifacts.

probe-application-filters.txt - scripts/m2/probe-mongo-or-some-none.ts, exit 0, run 1 Dec 2026 against
  m2_tenancy_mongo (MongoDB 8.2.5, port 27341), Prisma 6.12.0. It calls the APPLICATION'S OWN builders
  (utils/manager-scope.ts managerVisibleUsersWhere, managerTenantVisibleWhere) with each real manager's
  real building scope, in each handler's query form:
    GET /users                                   -> $size error, both managers
    GET /users/:userId                           -> $size error for 10 of 14 Users, per manager (20 of 28
                                                    requests, per this probe's committed per-user output;
                                                    the harness log of the first undeclared run was
                                                    overwritten and is not evidence). The route answers for
                                                    some ids and 500s for most; it is parked whole.
    GET /tenants                                 -> $size error, both managers (TenantController.ts:145)
    GET /tenants/:tenantId, /:tenantId/leases    -> $size error, both managers (denyIfManagerTenantDenied,
                                                    manager-scope.ts:268-275)
  Controls, all answering: each arm of managerTenantVisibleWhere's OR alone; managerVisibleUsersWhere's
  arm 0 (no some+none pair); the two halves of arm 2's pair alone. Its arms 1 and 2, which each carry
  their own nested some+none pair, fail alone too (manager-scope.ts:333-372).
probe-hand-built-pair.js - the first, hand-built isolation (OR[some, none] fails; each alone answers).

NOT KEPT: the harness log of the first undeclared run, which held the 500s as served, was overwritten
when the harness was restarted on the src fixes. The probe reproduces them with the same functions.
