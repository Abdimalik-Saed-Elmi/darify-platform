# P3-W2 report: association owner statement picker
Tip 9479ed6 on spike/b16-p3w2 (pushed). Not compiled (no node_modules).
- Association select: SearchableSelect + useAssociations (same as AssociationScope, GET /admin/associations).
- Owner select: SearchableSelect over useAssociation(id) units[].owners[] with a personId, deduped, sorted by name; sends personId. Disabled until association chosen; changing association clears owner.
- Query string: ?association=<id>&owner=<personId> pre-fills and runs at once. Suspense wrapper added for useSearchParams.
- Link: the owner name link on each arrears row (LevyArrearsPanel) already pointed at the statement page unfilled; it now carries both params. Statement view's "Owner statement" button left as is (no owner in scope).
- Components: 0 created, 3 reused (SearchableSelect, useAssociations, useAssociation). No new files, so no Follows comments.
- Existing files changed: app/dashboard/admin/reports/association-owner-statement/page.tsx; app/dashboard/admin/associations/[id]/_components/LevyArrearsPanel.tsx. allowlist untouched.
- Risks: owners with no personId are omitted from the select; the page keeps its own Label+select layout (not AssociationPicker, which writes the URL). Unverified by tsc.
- Questions: none.
