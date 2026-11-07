/**
 * Brief 9 GU (ARCH-REVIEW-J-F J-2): an import chain from a mapped file, through files that map to
 * no area, to code or a model the source area may not read, is a crossing.
 *
 * The code check skips unmapped files, so before this a one-line re-export in an unmapped folder
 * (`src/types/archrev-hop.ts` re-exporting platform's company settings, imported by core) was a hop
 * nobody saw. Here, for every mapped file F in area A, every import that resolves to an unmapped file
 * that is not a composition root is followed through further unmapped files; each mapped file T of
 * area B reached that way, and each Prisma model of area B used inside an unmapped file on the way,
 * is a violation `F -> hop:<T or model:M>` when A may not read B.
 *
 * Composition roots are not followed (they are their own rule: nothing may import them).
 *
 * Pure; built on code-check.ts's parser and resolver.
 */
import type { Area } from "./areas";
import { analyseSource, resolveImport, type SourceFile } from "./code-check";

export interface HopViolation {
  file: string;
  fromArea: Area;
  toArea: Area;
  /** The mapped file, or `model:<Model>`, reached. */
  target: string;
  /** The first unmapped file on the chain. */
  via: string;
  line: number;
  key: string;
}

export interface HopInput {
  files: readonly SourceFile[];
  areaOfFile: (path: string) => Area | undefined;
  isCompositionRoot: (path: string) => boolean;
  mayRead: (from: Area, to: Area) => boolean;
  areaOfModel: ReadonlyMap<string, Area>;
}

export function unmappedHopViolations(input: HopInput): HopViolation[] {
  const known = new Set(input.files.map((f) => f.path));
  const byPath = new Map(input.files.map((f) => [f.path, f]));
  const delegates = new Map<string, string>();
  for (const m of input.areaOfModel.keys()) delegates.set(m.charAt(0).toLowerCase() + m.slice(1), m);
  const factsCache = new Map<string, ReturnType<typeof analyseSource>>();
  const facts = (p: string) => {
    let f = factsCache.get(p);
    if (!f) {
      const file = byPath.get(p)!;
      f = analyseSource(file.path, file.text, delegates);
      factsCache.set(p, f);
    }
    return f;
  };
  const isHopFile = (p: string) => !input.areaOfFile(p) && !input.isCompositionRoot(p);

  /** Everything reached from an unmapped file through unmapped files: mapped files and models used. */
  const reachCache = new Map<string, { files: Set<string>; models: Set<string> }>();
  const reach = (start: string) => {
    const cached = reachCache.get(start);
    if (cached) return cached;
    const files = new Set<string>();
    const models = new Set<string>();
    const seen = new Set<string>([start]);
    const queue = [start];
    while (queue.length) {
      const u = queue.shift()!;
      const fu = facts(u);
      for (const m of fu.models) models.add(m.model);
      for (const imp of fu.imports) {
        const t = resolveImport(imp.spec, u, known);
        if (!t || seen.has(t)) continue;
        seen.add(t);
        if (input.isCompositionRoot(t)) continue;
        if (input.areaOfFile(t)) files.add(t);
        else queue.push(t);
      }
    }
    const r = { files, models };
    reachCache.set(start, r);
    return r;
  };

  const out: HopViolation[] = [];
  for (const file of input.files) {
    const fromArea = input.areaOfFile(file.path);
    if (!fromArea) continue;
    const seenKeys = new Set<string>();
    for (const imp of facts(file.path).imports) {
      const via = resolveImport(imp.spec, file.path, known);
      if (!via || !isHopFile(via)) continue;
      const r = reach(via);
      const add = (target: string, toArea: Area | undefined) => {
        if (!toArea || input.mayRead(fromArea, toArea)) return;
        const key = `${file.path} -> hop:${target}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        out.push({ file: file.path, fromArea, toArea, target, via, line: imp.line, key });
      };
      for (const t of r.files) add(t, input.areaOfFile(t));
      for (const m of r.models) add(`model:${m}`, input.areaOfModel.get(m));
    }
  }
  return out;
}
