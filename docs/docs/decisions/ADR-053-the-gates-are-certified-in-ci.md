# ADR-053 — The gates are certified in CI, never answered from a cache, and the web freeze holds through P5

**Date:** 2026-11-24
**Status:** accepted
**Builds on:** ADR-052. **Serves:** the standing rule that a gate must not answer differently on two machines with the same code.

**Question.** P2 carries the oracle into the new repository and is done when "a deliberately planted failure reddens each gate". Reddens **where**? And what happens to each individual gate in the move?

**Answer.** **In CI, on Linux, from a clean clone.** A gate is certified where it will be read, not on the machine that built it. This pulls GitHub Actions out of P7 and into P1 — which the review already called the highest-value three hours in the plan — and it makes three ports a precondition of closing P2 instead of a discovery after it:

- `scripts/golden-master/local-mongo.ts` boots a `mongod` replica set, trying a hardcoded `C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe` before falling back to `mongod` on PATH. CI needs a replica-set service.
- `queue-has-next.ps1` and `prove-queue-has-next.ps1` are PowerShell, and under ADR-052 they now live in `docs/`.
- `postinstall: patch-package` with `patches/whatsapp-web.js+1.34.7.patch` becomes `pnpm.patchedDependencies`.

**A cache must never decide a verdict.** Turborepo caches task results by input hash, and the archive's `turbo.json` caches `test` with nothing but `passThroughEnv` for the two database URLs — so the same code against a different database state replays a cached pass. The golden master seeds its own database and none of that is in turbo's hash. **CI runs the gate tasks with `--force`.** Developers keep the cache locally for speed, and `cache: false` additionally guards anything that boots a database. This is safe by construction rather than by discipline: a gate added next year by somebody who never read this ADR is still forced in CI. And **no `--passWithNoTests`, in any runner** — the archive's API uses it twice, and a config change that matches zero files must never exit 0.

**The web diff guard.** It is a freeze, not an output oracle: it fails when a branch modifies or deletes any file present on `origin/phase-0/screens` and absent from `harness/allowlist.json`, where each entry carries a written justification. P1 moves every web file, so every allowlist path would stop matching and the guard would fail on the whole tree. Because ADR-052 rewrites `phase-0/screens` so that its tree already holds files at `apps/web/`, the base ref still resolves: the allowlist paths are prefixed once and every accumulated written rule is kept. The guard then **holds the web frozen through P1–P5**, which is exactly what is wanted while the API moves underneath it. At P6 the file freeze is lifted deliberately and the lifting is recorded; the guard is re-scoped to `harness/colour-layers.mjs`, which reads the whole tree and is an invariant rather than a freeze.

**Considered options.**
- Closing P2 on this machine and taking CI at P7 was rejected. The oracle the whole migration rests on would be certified on exactly one machine, with a hardcoded path, while "the gate answers differently on two machines" stayed live through the entire critical path.
- `cache: false` on every gate task was the alternative to forcing in CI, and is kept as the belt to the braces. Alone it relies on each future gate's author remembering a flag.
- Re-basing the diff guard at P1 with an emptied allowlist was rejected: the paragraphs in that file are the record of why each web file was allowed to change.

**Amendment (2026-11-24, the owner's decision A of 09:50). One gate is Python until ticket 34.**
`scripts/money-verdicts/` — the money-verdict gate, its prover and its renderer — is Python, and
every other gate here is TypeScript, `.mjs` or PowerShell. It is **not** rewritten now, because it
works and its eighteen cases are green, and it **is** rewritten at ticket 34, because it has to be
anyway: there it reads a PostgreSQL schema instead of a Mongo one. One rewrite, not two.

Until then the rule above applies to it unchanged: **a gate that cannot run in CI is not a gate.**
So **CI provisions Python with the version pinned**, in the same job step that runs these scripts —
`3.14.7` is what produced the current list, read from the interpreter. An undeclared toolchain is
the two-machines fault wearing a different hat.

**What changed because of it.** The gate list is three places, not one sentence. `apps/api`: `scripts/golden-master/`, `scripts/suite-shards.js` with `prove-suite-shards.js`, `src/architecture/`. `apps/web`: `harness/plant.mjs`, `diff-guard.mjs`, `colour-layers.mjs`, `dom-snapshot.mjs` with its 337 recorded baselines, `typecheck-gate.mjs` with `prove-typecheck-gate.mjs`. `docs/`: `queue-has-next.ps1`. Two corrections fall out: **`land.sh` exists in no repository and never did** — the local gate is `npm test`, which is `node scripts/suite-shards.js && npm run -s test:business-day` — and CI must not check out with `fetch-depth: 2`, as the archive's does, or no comparison can reach its base.
