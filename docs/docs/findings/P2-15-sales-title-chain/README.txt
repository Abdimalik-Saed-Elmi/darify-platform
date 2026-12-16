P2-15 (issue #194) - sales' title chain and inventory items on NestJS: six no-money writes and five reads. Evidence index.

SCOPE (plan 03 section 2, "Sales, outside the doors", the no-money half):
  writes  POST  /api/v1/admin/sales/units/:unitId/inventory-item           (Sales.Routes.ts, sales.controller.ts)
          POST  /api/v1/admin/sales/units/:unitId/inventory-item/detach
          POST  /api/v1/admin/sales/title/units/:unitId/chain             (Title.Routes.ts, TitleController.ts)
          PATCH /api/v1/admin/sales/title/chains/:chainId
          POST  /api/v1/admin/sales/title/chains/:chainId/links
          POST  /api/v1/admin/sales/title/chains/:chainId/evidence        (JSON or multipart, field "file")
  reads   GET   /api/v1/admin/sales/units/:unitId/inventory-items
          GET   /api/v1/admin/sales/title/rules
          GET   /api/v1/admin/sales/title/units/:unitId/chain
          GET   /api/v1/admin/sales/title/chains/:chainId
          GET   /api/v1/admin/sales/title/chains/:chainId/completeness
  stay on Express (money, Phase 3): the listings (asking price), the building attach and its PATCH (#110's ruling),
  POST .../title/deals/:dealId/double-sale and POST .../title/holds/:holdId/resolve (carved out in
  core-writes/module.ts), and the double-sale preview and holds GETs beside them.

MONEY AND isSet, CONFIRMED AT THE PIN:
  - core-writes observation (observe.ts set "sales-title", Express on MongoDB): the six writes touch only AuditLog,
    SalesInventoryItem, UnitEvent, TitleChain, TitleLink, TitleEvidence, Person, Document (observations.json
    salesTitle). Classes SI1, SI2, ST1-ST4 are class NO; inventory.ts refuses a class-NO route whose observation writes
    a money model or a MONEY-verdict column, and gate.mjs passed (exit 0, problems []).
  - askingPriceMinor / offerPriceMinor / depositMinor: none is in the six routes' schemas or services
    (sales.validation.ts has askingPriceMinor only in the listing schemas).
  - title-chain.service.ts:375 (the `relinquishedOn: { isSet: false }` arm) is inside recordSaleOnTitleChain, whose one
    production caller is deal.service.ts:537 (the deal close). None of the six routes calls it; the only other isSet
    in the services they reach is a comment (inventory-item.service.ts:42, the #160 fix).

PIN: the comparator inputs, the write inventory and an Express-vs-Express dry run (DRY=1 RUNS=1, pin = head):
  dry-attempt1-detach-not-an-allowed-auxiliary/      CANNOT ANSWER: the attach file's scenario used detach as setup.
  dry-attempt2-setup-where-names-a-unit-by-reference/ CANNOT ANSWER: run.ts's applyEdit maps a setup where's plain
                                                      values only; the Unit is now named by its fixture-unique number.
  dry3/    inventory-item PASS, inventory-item-detach PASS; title-unit-chain FAIL (1 of 39): the 409 for a Unit that
           already has a chain names that chain's id (title-chain.service.ts:168), an ObjectId on one arm and a cuid on
           the other. That branch moved to the handover test (bindings.ts says so); nothing else in the reached
           services interpolates an id into a message.
  dry4/    ONLY the four title lanes, after regenerating: each PASS. The two inventory scenario files are byte-identical
           to the ones dry3 ran (git hash-object before and after the regeneration: 077e8d7a, 0b5500ab).

HANDOVER TEST: apps/api/src/gateway/sales-title-handover.test.ts, recording src/gateway/__recordings__/sales-title.json
  written at the pin with P2_RECORD_SALES_TITLE=1. It holds what the comparator cannot send: a body naming a row by id
  (a Person, a title link, a Document, an Address), another Company's Unit, chain, Person or Address, an open Listing,
  an Address written from the body, the uploaded file's 2xx (a fake store keyed by the bytes' sha256), the 409 naming
  the existing chain, the five reads, the neighbours that stay on Express, and the rate limiter's window.

  What the first recording attempt taught (its named-for checks failed, so it was not kept): a user with no Company is
  refused by the sales switch (403 MODULE_DISABLED) before any handler asks for the Company, so the handlers'
  "Company ID required" 400 cannot be reached over HTTP on these routes; a :param that does not decode answers the
  legacy global handler's 500 after the switches (403 MODULE_DISABLED first while sales is suspended - both recorded);
  an existing Document that is not private is refused 422 DOCUMENT_NOT_PRIVATE.

READ LANES: no postgres-boot lane (scripts/postgres-boot/lanes) mounts Sales.Routes.ts or Title.Routes.ts, and no M2
  lane claims an admin/sales read, so there is no read lane to retake for these five reads; they are held by the
  handover recording, byte for byte.
