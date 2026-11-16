# Change start date: web report

Branch spike/b19-startdate-web, worktree C:\dev\sukaan-wt\b16-webfix. Components created: 1.

Control: a "Change start date" outline button (same style and size as "Change units") sits right beside "Change units" under the Property Management row of the Businesses step of the building form (edit mode, open PM period, not read-only). Property Management only.

Dialog: title "Change start date", one help sentence, a red FeedbackBlock for a refusal, a bulleted list of the API's `details.documents[].label` for START_MOVE_STRANDS_DOCUMENTS, "New start date" (DateInput, pre-filled with the current start), "Reason" (Textarea, required, max 500), buttons Keep and "Change start date" (disabled until the date differs and a reason is given). Success: closes, toast "Start date changed for this building", then c.refresh("pm") (as Change units). Refusal: API sentence in the block and in a destructive toast (as the neighbours).

Modelled on: EndAttachmentDialog.tsx (Dialog, DateInput, Keep/confirm) with the Textarea and Field/FeedbackBlock of the Businesses step; call via postAttachment (apiFetch, formatApiError) in businesses-api.ts.

Files created: app/dashboard/admin/buildings/_components/ChangeStartDateDialog.tsx
Existing files changed: app/dashboard/admin/buildings/_components/BusinessesStep.tsx

Doubts: node_modules absent, so nothing was type-checked or run. "Administrators only" is as "Change units" is (same button block; the page is under /admin); I added no extra role check. The building detail page (BuildingBusinessesTable) was not touched.
