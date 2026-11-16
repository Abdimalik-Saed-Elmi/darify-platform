# Country default for a new building
API f21adce (spike/b20-country): GET /admin/buildings/location-defaults -> { success: true, data: { defaultCountry } } via companyDefaultCountry (shared with the location read). Registered before /:id routes, canonical router only (not manager, not /branches). Admin gate is the router-level authorize(ADMIN).
Tests added to BuildingController.pin.test.ts; NOT_PM regex added in pm-routes-characterisation.test.ts (no fixture JSON change).
Web (spike/b20-country-web): BuildingFormWizard.tsx only; useQuery in create mode, applied once unless the person touched the country.
