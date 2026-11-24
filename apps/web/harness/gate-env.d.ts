/**
 * THE TYPECHECK GATE'S AMBIENT TYPES, COMMITTED (item S; the owner, 23 November 2026, 16:50 and the
 * queue's rule: "a gate must not be able to answer differently on two machines with the same code").
 *
 * This file exists because `next-env.d.ts` cannot be trusted as a gate input. Next REGENERATES it,
 * it is gitignored, and as of Next 16.2.1 it contains a third line:
 *
 *     import "./.next/dev/types/routes.d.ts";
 *
 * That import pulls a DEV-SERVER-GENERATED file into the TypeScript program, and `exclude` cannot
 * keep it out: `exclude` only filters the `include` globs, never a file something imports. The
 * generated file also uses syntax the pinned tsc cannot parse, so `tsc --noEmit` exited 2 with
 * hundreds of errors on a clean tree - but ONLY on a machine where a dev server had run. Same code,
 * two answers. That is the fault, and the exit code was merely how it showed.
 *
 * So the gate reads THIS file instead of the generated one: the two reference directives that
 * `next-env.d.ts` actually contributes, with nothing generated behind them. It is committed, so
 * every machine checks the same inputs.
 *
 * It does NOT reference the generated route types, which means the gate does not typecheck Next's
 * typed-route literals. That is a deliberate, named trade: a gate that answers the same everywhere
 * about most of the code is worth more than one that answers about all of it on one laptop and
 * refuses to answer on another. If typed routes are ever to be checked, the generated file has to
 * become a build step the gate runs itself - not an artifact it hopes is lying around.
 */

/// <reference types="next" />
/// <reference types="next/image-types/global" />
