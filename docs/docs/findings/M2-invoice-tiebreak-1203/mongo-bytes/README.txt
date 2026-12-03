THE MONGO ARM'S BYTES, BEFORE AND AFTER THE TIEBREAK - AND WHY "BYTE-IDENTICAL" WAS NOT AVAILABLE.

Ticket 72's third acceptance criterion reads: "The Mongo arm's responses byte-identical before and
after, proved on a lane copy". IT IS NOT MET, AND IT CANNOT BE. The measurement that the ticket's
FIRST criterion required says why: MongoDB's within-tie order is the collection's physical scan
order (../measure/, layout control `insertionOrderChangedTheSortOutput: true`), so no deterministic
key reproduces it and any total order changes those bytes. Rather than drop the criterion, it was
RUN: the arm's bytes were captured before and after on the same databases, with nothing changed but
the handler, and the difference is enumerated here. The change is declared as an intentional
behaviour change, pinned at the new order.

HOW IT WAS CAPTURED (the exact commands, with their exit codes)

  # the lane copy, both arms loaded, the Mongo-side harness on 4891 (driver step `serve`)
  cd apps/api && node scripts/m2/capture-invoice-list-bytes.mjs \
    --base=http://127.0.0.1:4891 \
    --mongo="mongodb://127.0.0.1:27411/m2_p66_financial_manager_mongo?replicaSet=t72fm" \
    --db=m2_p66_financial_manager_mongo --out=<findings>/mongo-bytes/before \
    --label=before-the-tiebreak --handler-orderby='{ invoiceDate: "desc" }'
  exit 0   (8 requests, all 200, all non-empty)

  # the handler changed, the SAME databases, the harness restarted on the same ports
  ... --out=<findings>/mongo-bytes/after --label=after-the-tiebreak \
      --handler-orderby='[{ invoiceDate: "desc" }, { createdAt: "desc" }, { invoiceNumber: "desc" }]'
  exit 0

  cd apps/api && node scripts/m2/capture-invoice-list-bytes.mjs \
    --compare=<findings>/mongo-bytes/before --with=<findings>/mongo-bytes/after > before-vs-after.json
  exit 1   (the verdict: CHANGED - exit 0 would have meant byte-identical)

The requests are the comparator's own four list shapes per manager, with the comparator's own
x-harness-* principal headers (run.ts headersFor), so these are the bytes the comparator compares.

WHAT CHANGED (before-vs-after.json, every figure a field of it)

  all 8 requests' bytes changed; `everySharedRowKeptItsMoneyFields: true` for all 8
  the three UNCUT lists (hassan's 41-row building filter, sahra's 28-row default page and her
    building filter) keep the SAME SET of rows - only the order moved
  the five CUT pages change their row set, which is what a different total order must do:
    hassan default page (50 of 93): 47 of 50 rows in common
    hassan page 1 / page 2 at limit 5: 0 of 5 in common (the tie group is re-cut from the top)
    sahra page 1 at limit 5: 0 of 5; her page 2 at limit 5: 2 of 5
  not one invoice that appears in both captures differs in invoiceNumber, totalAmount, paidAmount,
    balance or status - the money follows the record, and no record's money moved

So: the rows the user sees on a CUT page change (they had to - the old cut was arbitrary and is now
defined), the rows on an UNCUT page are the same rows in a defined order, and no invoice's money
changed. That is the whole behaviour change, measured rather than asserted.
