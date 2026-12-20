/**
 * GOLDEN-MASTER STEPS ARE APPENDED, NEVER INSERTED (Phase 3 F3; plan 02 §2 item 4).
 *
 * The core scenario (../scenario.ts) writes the 30 recorded outputs of stages 00-05, and run.ts writes manifest.json
 * beside them: 31 files, which never move. A money slice that needs the golden master to exercise more (plan 02 §3,
 * the "add ..." column) does NOT edit the scenario. It appends ONE step: its registration to STEP_REGISTRY in
 * ./registry.ts and its loader to STEP_LOADERS below. Steps run in the registry's order, after stage 05, on both arms, each against the books the core scenario (and every earlier step) left.
 *
 * HOW A SLICE APPENDS A STEP
 *   1. Write `extensions/<dir>.ts` exporting `run(ctx: ExtensionContext): Promise<ExtensionOutput[]>`. It calls the
 *      app only through ctx.call with a loader from ../handlers/ (its own area's file), as the scenario does, and it
 *      imports app code only dynamically (the rule in ../handlers/handler.ts). Each output's `file` is relative to
 *      the step's directory. Plan 02 §2 asks each step to end with its own books: `ctx.booksAfter()` returns the
 *      trial balance at 2025-03-31, every journal line and Cash & Bank, ready to record as `books-after.json`.
 *   2. Append `{ name, dir, files }` at the END of STEP_REGISTRY (./registry.ts), in merge order, and its loader
 *      `"<dir>": () => import("./<dir>")` at the end of STEP_LOADERS below. They are two lists because the landing
 *      gate reads the registry and must not import a step (./registry.ts says why); the scenario refuses them disagreeing.
 *      `dir` is the step's own top-level output directory (e.g. "06-c1-bank-deposit"): not a core stage's directory,
 *      not another step's. `files` lists EVERY file the step writes, relative to `dir` - the run refuses a step that
 *      writes a file it did not list, or does not write one it did. run.ts adds `<dir>/manifest.json` itself.
 *   3. Nothing else. The 31 core files are untouched (the step's records are created after theirs, so R1's creation
 *      ordinals in them do not move, and manifest.json counts only what the core scenario left - see run.ts).
 *
 * HOW THE LANDING GATE READS A NEW STEP (compare.ts, addedByExtensionSteps)
 *   - Against a baseline that PREDATES the step (main, before the slice merges) the step's directory is wholly absent
 *     on the baseline side. Its files are then ADDED, not differing - but only when the candidate holds EXACTLY the
 *     files the registry lists for that directory (plus its manifest.json). A file in an unregistered directory, a
 *     registered file missing, an unregistered file in a registered directory: each still differs, and the gate fails.
 *   - Against a baseline that HAS the step (every later landing; MongoDB against PostgreSQL at one head) the files are
 *     compared byte for byte like any other, with the same expected-differences judge.
 *   No baseline is re-recorded and no expected-differences entry is added for a new step.
 *
 * Both lists are empty until the first money slice appends to them.
 */
import type { PrismaClient } from "@prisma/client";
import type { SortRule } from "../canonical";
import type { NetworkGuard } from "../controls";
import type { Handler } from "../handlers/handler";
import type { Call } from "../scenario";
import { STEP_REGISTRY, type StepRegistration } from "./registry";

export { addedByExtensionSteps, loaderProblems, registryProblems, STEP_MANIFEST, STEP_REGISTRY, stepOutputProblems, type StepRegistration } from "./registry";

/** One recorded output of a step; `file` is relative to the step's own directory. */
export type ExtensionOutput = { file: string; endpoint: string; screen: string; value: unknown; sorts?: SortRule[] };

export type ExtensionContext = {
  db: PrismaClient;
  log: (m: string) => void;
  net: NetworkGuard;
  company: { id: string };
  user: { id: string; companyId: string; role: string; email: string };
  /** The scenario's own in-process call (its request/response double, the demo admin as req.user). */
  call: (handler: Handler, input?: { params?: object; query?: object; body?: unknown; headers?: Record<string, string> }) => Promise<Call>;
  /** Throws unless the call answered below 300, as the scenario's `ok` does. */
  ok: (c: Call, what: string) => Call;
  /** The books after the step, for `books-after.json`: trial balance at 2025-03-31, every journal line, Cash & Bank. */
  booksAfter: () => Promise<ExtensionOutput["value"]>;
};

/** A step as the scenario runs it: its registration (./registry.ts) and its loader (STEP_LOADERS below). */
export type ExtensionStep = StepRegistration & {
  load: () => Promise<{ run: (ctx: ExtensionContext) => Promise<ExtensionOutput[]> }>;
};

/**
 * Each registered step's loader, keyed by its `dir`: `"06-c1-bank-deposit": () => import("./06-c1-bank-deposit")`.
 * Appended in the same order as STEP_REGISTRY. The import stays a literal so every tool that follows imports (tsc,
 * the P2-04 reach gate) sees what the scenario now loads.
 */
export const STEP_LOADERS: Readonly<Record<string, ExtensionStep["load"]>> = {
  "06-c1-bank-deposit": () => import("./06-c1-bank-deposit"),
  "07-o1-h1-ownership-handover": () => import("./07-o1-h1-ownership-handover"),
  "08-i1-invoice-edit": () => import("./08-i1-invoice-edit"),
};

/** The steps in registry order, each with its loader (one missing is refused by the scenario through loaderProblems). */
export const EXTENSION_STEPS: readonly ExtensionStep[] = STEP_REGISTRY.map((s) => ({
  ...s,
  load: STEP_LOADERS[s.dir] ?? (() => Promise.reject(new Error(`no loader for step "${s.name}" (${s.dir})`))),
}));
