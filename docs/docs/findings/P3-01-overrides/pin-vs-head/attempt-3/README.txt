Attempt 3 (after the createdAt fixture fix): grant run 1 FAIL - six 2xx scenarios differ in the ORDER of the bill's
overrides (GET /:companyId/billing, data.overrides): companyBillingPicture read CompanyOverride with no order, so MongoDB
answered insertion order and PostgreSQL heap order. Fixed in the code (company-override.service.ts): on PostgreSQL the
read asks for MongoDB's order - legacy_id (the ObjectId), then createdAt, then id; MongoDB's read is unchanged.
(Attempt 2 could not start: the dbpath of attempt 1 still existed; a new prefix was used. Its empty output is not kept.)
