# Run decisions

The standing rule (Brief 8): when the choice is between two safe options and one is smaller, the smaller is taken and recorded here in one line. Anything touching money, the client's real data, anything irreversible, anything contradicting an accepted ADR, or a difference a user would notice goes to the round 6 file instead.

## Brief 8 (2026-11-07)

### Orchestrator
- O-1. One base for all ten sections: merge the rehearsal (628cf7d) and the Tier 2 tip (a083872) into `spike/three-lines-base`, rather than ten sections each picking a base. Source branches unmoved.
- O-2. `DocumentNumberCounter` registered `books` (AT-1's throwaway tree had `pm`; never committed), so assoc and sales can number documents without reading pm.
- O-3. The port branch is left out of the base (it sits on the pre-rehearsal step line; merging it would replay steps 3–7 twice). Only section A touches it.
- O-4. Sections do not write the shared decision, questions or progress files; the orchestrator files them from each section's report, so the round 6 filter is applied once.
