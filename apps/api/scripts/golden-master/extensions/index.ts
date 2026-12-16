/**
 * GOLDEN-MASTER STEPS ARE APPENDED, NEVER INSERTED (Phase 3 F3; plan 02 §2 item 4).
 *
 * The core scenario (../scenario.ts) writes the 30 recorded outputs of stages 00-05, and run.ts writes manifest.json
 * beside them: 31 files, which never move. A money slice that needs the golden master to exercise more (plan 02 §3,
 * the "add ..." column) does NOT edit the scenario. It appends ONE step to EXTENSION_STEPS below. Steps run in this
 * list's order, after stage 05, on both arms, each against the books the core scenario (and every earlier step) left.
 *
 * HOW A SLICE APPENDS A STEP
 *   1. Write `extensions/<dir>.ts` exporting `run(ctx: ExtensionContext): Promise<ExtensionOutput[]>`. It calls the
 *      app only through ctx.call with a loader from ../handlers/ (its own area's file), as the scenario does, and it
 *      imports app code only dynamically (the rule in ../handlers/handler.ts). Each output's `file` is relative to
 *      the step's directory. Plan 02 §2 asks each step to end with its own books: `ctx.booksAfter()` returns the
 *      trial balance at 2025-03-31, every journal line and Cash & Bank, ready to record as `books-after.json`.
 *   2. Append `{ name, dir, files, load: () => import("./<dir>") }` at the END of EXTENSION_STEPS, in merge order.
 *      `dir` is the step's own top-level output directory (e.g. "06-c1-bank-deposit"): not a core stage's directory,
 *      not another step's. `files` lists EVERY file the step writes, relative to `dir` - the run refuses a step that
 *      writes a file it did not list, or does not write one it did. run.ts adds `<dir>/manifest.json` itself.
 *   3. Nothing else. The 31 core files are untouched (the step's records are created after theirs, so R1's creation
 *      ordinals in them do not move, and manifest.json counts only what the core scenario left - see run.ts).
 *
 * HOW THE LANDING GATE READS A NEW STEP (compare.ts, addedByExtensionSteps)
 *   - Against a baseline that PREDATES the step (main, before the slice merges) the step's directory is wholly absent
 *     on the baseline side. Its files are then ADDED, not differing - but only when the candidate holds EXACTLY the
 *     files this list registers for that directory (plus its manifest.json). A file in an unregistered directory, a
 *     registered file missing, an unregistered file in a registered directory: each still differs, and the gate fails.
 *   - Against a baseline that HAS the step (every later landing; MongoDB against PostgreSQL at one head) the files are
 *     compared byte for byte like any other, with the same expected-differences judge.
 *   No baseline is re-recorded and no expected-differences entry is added for a new step.
 *
 * The list is empty until the first money slice appends to it.
 */
import type { PrismaClient } from "@prisma/client";
import type { SortRule } from "../canonical";
import type { NetworkGuard } from "../controls";
import type { Handler } from "../handlers/handler";
import type { Call } from "../scenario";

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

export type ExtensionStep = {
  /** The plan's step name, e.g. "C1 bank deposit, account opening balance, deposit delete". */
  name: string;
  /** The step's own top-level output directory. */
  dir: string;
  /** Every file the step writes, relative to `dir` (run.ts adds `manifest.json`). */
  files: readonly string[];
  load: () => Promise<{ run: (ctx: ExtensionContext) => Promise<ExtensionOutput[]> }>;
};

/** Appended in merge order. Never insert, never reorder, never edit a merged step's outputs. */
export const EXTENSION_STEPS: readonly ExtensionStep[] = [];

/** The file run.ts writes in each step's directory, beside the step's own files. */
export const STEP_MANIFEST = "manifest.json";

/**
 * Refusals for the registry itself (pure): a directory that is not one plain segment, a core stage's directory, two
 * steps on one directory, a step that lists no file or lists one twice or lists the manifest run.ts writes.
 */
export function registryProblems(steps: readonly ExtensionStep[], coreDirs: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const s of steps) {
    if (!/^[0-9A-Za-z][0-9A-Za-z._-]*$/.test(s.dir) || s.dir.includes("..")) problems.push(`step "${s.name}": dir "${s.dir}" is not one plain path segment`);
    if (coreDirs.has(s.dir)) problems.push(`step "${s.name}": dir "${s.dir}" is a core stage's directory`);
    if (seen.has(s.dir)) problems.push(`step "${s.name}": dir "${s.dir}" is already another step's`);
    seen.add(s.dir);
    if (!s.files.length) problems.push(`step "${s.name}": lists no file`);
    if (new Set(s.files).size !== s.files.length) problems.push(`step "${s.name}": lists a file twice`);
    if (s.files.includes(STEP_MANIFEST)) problems.push(`step "${s.name}": lists ${STEP_MANIFEST}, which run.ts writes`);
    for (const f of s.files) if (f.startsWith("/") || f.split("/").some((p) => p === ".." || p === "")) problems.push(`step "${s.name}": file "${f}" is not a relative path inside its dir`);
  }
  return problems;
}

/** Refusals for one step's run (pure): the files it wrote must be exactly the files it registered. */
export function stepOutputProblems(step: ExtensionStep, outputs: readonly ExtensionOutput[]): string[] {
  const wrote = outputs.map((o) => o.file);
  const listed = new Set(step.files);
  const problems: string[] = [];
  for (const f of wrote) if (!listed.has(f)) problems.push(`step "${step.name}" wrote ${f}, which it does not register`);
  for (const f of step.files) if (!wrote.includes(f)) problems.push(`step "${step.name}" registers ${f} and did not write it`);
  if (new Set(wrote).size !== wrote.length) problems.push(`step "${step.name}" wrote one file twice`);
  return problems;
}

/**
 * The landing gate's view (pure): which candidate-only files are ADDED by a registered step rather than differing.
 * A step's files are added only when the baseline has NO file under its directory and the candidate has exactly the
 * registered files (and the step manifest) there; otherwise nothing of that directory is added, so every one of its
 * files falls through to the ordinary comparison and fails it. `notes` says why a present directory was not accepted.
 */
export function addedByExtensionSteps(
  baselineFiles: readonly string[],
  candidateFiles: readonly string[],
  steps: readonly ExtensionStep[] = EXTENSION_STEPS,
): { added: Map<string, string>; notes: string[] } {
  const added = new Map<string, string>();
  const notes: string[] = [];
  for (const s of steps) {
    const under = (files: readonly string[]) => files.filter((f) => f.startsWith(`${s.dir}/`)).map((f) => f.slice(s.dir.length + 1));
    const base = under(baselineFiles);
    const cand = under(candidateFiles);
    if (base.length || !cand.length) continue;
    const expected = new Set([...s.files, STEP_MANIFEST]);
    const missing = [...expected].filter((f) => !cand.includes(f)).sort();
    const extra = cand.filter((f) => !expected.has(f)).sort();
    if (missing.length || extra.length) {
      notes.push(
        `${s.dir}/ is new on the candidate but is not exactly what step "${s.name}" registers` +
          `${missing.length ? `; missing: ${missing.join(", ")}` : ""}${extra.length ? `; not registered: ${extra.join(", ")}` : ""}`,
      );
      continue;
    }
    for (const f of cand) added.set(`${s.dir}/${f}`, s.name);
  }
  return { added, notes };
}
