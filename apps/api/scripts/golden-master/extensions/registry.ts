/**
 * THE APPENDED STEPS' REGISTRY - names, directories and files only, and the pure judges over them (Phase 3 F3).
 *
 * This file imports nothing. compare.ts (the landing gate) and run.ts read it, and they must not reach the app's code
 * through it: the P2-04 gate (scripts/p2/mongo-bound-suites/reach.mjs) follows every import, type-only ones included,
 * and a gate script that reached the scenario, the handlers or a step would count as a suite reaching the
 * buildings/core handlers. So what a step IS (STEP_REGISTRY, here) and how it RUNS (STEP_LOADERS, ./index.ts) are two
 * lists; a slice appends to both, in the same order, and the scenario refuses a registry and loaders that disagree.
 * The rest of the procedure is in ./index.ts.
 */

/** What the landing gate and run.ts know of a step. */
export type StepRegistration = {
  /** The plan's step name, e.g. "C1 bank deposit, account opening balance, deposit delete". */
  name: string;
  /** The step's own top-level output directory; its code is ./<dir>.ts, loaded by STEP_LOADERS[dir] in ./index.ts. */
  dir: string;
  /** Every file the step writes, relative to `dir` (run.ts adds `manifest.json`). */
  files: readonly string[];
};

/** Appended in merge order. Never insert, never reorder, never edit a merged step's outputs. */
export const STEP_REGISTRY: readonly StepRegistration[] = [
  // #205 (P3 M01): a bank deposit, an account's Opening Balance, a deposit deleted (./06-c1-bank-deposit.ts).
  { name: "C1 bank deposit, account opening balance, deposit delete", dir: "06-c1-bank-deposit", files: ["transcript.json", "bank-deposits.json", "books-after.json"] },
  { name: "O1 ownership edit and delete; H1 handover of a let unit", dir: "07-o1-h1-ownership-handover", files: ["transcript.json", "rows-after.json", "books-after.json"] },
  // #222 (P3 M02): an Invoice edited, then paid (./08-i1-invoice-edit.ts).
  { name: "I1 invoice edit then pay", dir: "08-i1-invoice-edit", files: ["transcript.json", "invoice.json", "books-after.json"] },
];

/** The file run.ts writes in each step's directory, beside the step's own files. */
export const STEP_MANIFEST = "manifest.json";

/**
 * Refusals for the registry itself (pure): a directory that is not one plain segment, a core stage's directory, two
 * steps on one directory, a step that lists no file or lists one twice or lists the manifest run.ts writes.
 */
export function registryProblems(steps: readonly StepRegistration[], coreDirs: ReadonlySet<string>): string[] {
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
export function stepOutputProblems(step: StepRegistration, outputs: readonly { file: string }[]): string[] {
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
  steps: readonly StepRegistration[] = STEP_REGISTRY,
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

/** Refusals for the loaders (pure): every registered step has exactly one loader, and no loader has no registration. */
export function loaderProblems(steps: readonly StepRegistration[], loaderDirs: readonly string[]): string[] {
  const problems: string[] = [];
  const registered = new Set(steps.map((s) => s.dir));
  for (const s of steps) if (!loaderDirs.includes(s.dir)) problems.push(`step "${s.name}": no loader for "${s.dir}" in extensions/index.ts STEP_LOADERS`);
  for (const d of loaderDirs) if (!registered.has(d)) problems.push(`loader "${d}" in extensions/index.ts STEP_LOADERS has no step in extensions/registry.ts STEP_REGISTRY`);
  return problems;
}
