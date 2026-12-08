#153 - THE THREE PLANTS ON src/gateway/overrides-handover.test.ts, each made in apps/api/src/services/company-override.service.ts,
the test run with vitest's JSON reporter (the file beside this, plant-<name>.json), and the file put back.

  ignore-postgres-spelling   overrideKindOf returns the stored kind as it is (`return s;`)          -> vitest exit 1, 1 failed (the twins)
  count-revoked-grant        overrideIsLive no longer returns false for a revoked override          -> vitest exit 1, 3 failed
  percent-as-amount          computeBilling takes discountPercent off as money (beforeDiscount - p)  -> vitest exit 1, 3 failed

Reverted: git hash-object of the file after the three runs = 07c0f149bbbeb5571d99ffb1eb45182cd0b34359 = git rev-parse
HEAD:apps/api/src/services/company-override.service.ts before them. Unplanted, the same test file passes (6 of 6) at the head.
