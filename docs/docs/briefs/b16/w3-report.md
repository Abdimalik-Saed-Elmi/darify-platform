# W3 report: association screens (Brief 16 item 7)

Branch spike/b16-w3 (from phase-0/screens 27f8984). Not type-checked or built (no node_modules, by instruction).

Existing file modified (guard allowlist reason: the association page gains the building block, grouped roster, sentences, Committee section and bylaws rows):
- app/dashboard/admin/associations/_components/AssociationDetailView.tsx

Created:
- _components/association-building-api.ts (follows association-api.ts; types, labels, two hooks)
- _components/AssociationBuildingBlock.tsx (follows BuildingDetailView.tsx; hero, StatTiles, Location, Building details, Shared facilities, Photo gallery)

Analogues: building block = BuildingDetailView sections copied locally; grouped roster = AutoGenerateInvoices group row (bg-slate-100/70, icon, count, group total); Committee = existing roster table (th/td/tr, dated rows, formatOwnerInvoiceDate); sentences = text-sm text-slate-500 paragraphs in Section bodies (no callout); details rows = existing DetailRow, quorum via formatPercent(bp/10000).

Components: created 1 (AssociationBuildingBlock; its Section/DetailRow/StatTile are local copies, per pattern 2). Reused: Badge, DocumentPreviewDialog, business-kit th/td/tr/num/surface/StatusPill, buildMediaGallery, Section/DetailRow/StatTile already local to the view.

Behaviour: building blocks, the two roster sentences, Committee and bylaws rows render only when the association has an OPEN building attachment and the data has loaded (nothing while loading or on error). Roster is grouped by building (name from GET /buildings/:id), "Plots" last, only when at least one unit has a buildingId; otherwise it is the flat roster exactly as today, with the same tfoot 100% total. Shared-facilities sentence sits in the "Shared facilities" section inside each building block. Shared parts shown = those with no effectiveTo. If two buildings are attached, the bylaws rows carry the building name in the label.

Not built for want of data: nothing needing an invented endpoint. Bylaws document link not shown (bylawsDocumentId has no read path named in the contract).

Contract errors / questions:
1. Section 3.2's period shape for the by-association route lists no buildingId, yet the page needs it to pick the building. I typed it as required; the API builder must return it.
2. sharedParts[] and committee[] item shapes: contract gives "[...]" for sharedParts; I assumed { id, kind, name, note?, effectiveFrom?, effectiveTo? }.
3. Committee rows from ended periods are not shown (only open attachments are read).
