import { analyseSource, resolveImport, type SourceFile } from "./code-check";
import { PRISMA_CLIENT_FILE } from "./composition-root";

/**
 * ADR-057's DEPENDENCY RULE inside a layered NestJS module (issue #103, the first one:
 * src/business/core/facility). A module is layered when it has any of the four layer folders.
 *
 *   domain/          imports nothing outside its own domain folder: no NestJS, no Prisma, no Express,
 *                    nothing HTTP, no package at all.
 *   application/     imports only its module's domain/ and application/.
 *   presentation/    never imports its module's infrastructure/, nor @prisma/client, and nothing it
 *                    reaches - transitively, through any src file - is src/lib/prisma.ts or an
 *                    infrastructure/ file. So a Prisma delegate is reachable only from infrastructure.
 *   infrastructure/  free (it is where Prisma lives).
 *   <module>.module.ts is the module's own wiring and is free, as a composition root is.
 *
 * A pure function over the source files, so a plant (a copy of the files with one bad import added) can
 * prove each rule reddens - layer-rule.test.ts.
 */
// <area folder>/<module>/<layer>/. The area folders are src/business/<area>, src/platform/billing and src/platform (ADR-060).
const LAYERED = /^src\/(?:business\/[^/]+|platform\/billing|platform(?!\/billing\/))\/[^/]+\/(domain|application|presentation|infrastructure)\//;
const LAYERS = ["domain", "application", "presentation", "infrastructure"] as const;
type Layer = (typeof LAYERS)[number];

function layerOf(path: string): { root: string; layer: Layer } | null {
  const m = LAYERED.exec(path);
  if (!m) return null;
  return { root: path.slice(0, m[0].length - m[1].length - 2), layer: m[1] as Layer };
}

export function layerRuleFailures(files: readonly SourceFile[]): string[] {
  const out: string[] = [];
  const known = new Set(files.map((f) => f.path));
  const text = new Map(files.map((f) => [f.path, f.text]));
  const cache = new Map<string, Array<{ spec: string; target?: string; line: number }>>();
  // Lazily: only the layered files and what they reach are parsed, not the whole tree.
  const importsOf = (path: string) => {
    let got = cache.get(path);
    if (!got) {
      const src = text.get(path);
      got = src === undefined ? [] : analyseSource(path, src, new Map()).imports.map((i) => ({ ...i, target: resolveImport(i.spec, path, known) }));
      cache.set(path, got);
    }
    return got;
  };

  const reaches = (start: string): Set<string> => {
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length) {
      const p = stack.pop()!;
      for (const i of importsOf(p)) {
        if (i.target && !seen.has(i.target)) {
          seen.add(i.target);
          stack.push(i.target);
        }
      }
    }
    return seen;
  };

  for (const f of files) {
    const at = layerOf(f.path);
    if (!at) continue;
    const own = (layer: Layer) => `${at.root}/${layer}/`;
    for (const i of importsOf(f.path)) {
      const where = `${f.path}:${i.line} imports "${i.spec}"`;
      if (at.layer === "domain" && !(i.target && i.target.startsWith(own("domain")))) {
        out.push(`${where}: the domain layer imports nothing outside its domain folder (ADR-057)`);
      }
      if (at.layer === "application" && !(i.target && (i.target.startsWith(own("domain")) || i.target.startsWith(own("application"))))) {
        out.push(`${where}: the application layer imports only its module's domain and application (ADR-057)`);
      }
      if (at.layer === "presentation") {
        if (i.target && layerOf(i.target)?.layer === "infrastructure") out.push(`${where}: presentation never imports infrastructure (ADR-057)`);
        if (i.spec === "@prisma/client" || i.spec.startsWith("@prisma/client/")) out.push(`${where}: presentation never imports Prisma (ADR-057)`);
      }
    }
    if (at.layer === "presentation") {
      for (const r of reaches(f.path)) {
        if (r === PRISMA_CLIENT_FILE) out.push(`${f.path} reaches ${PRISMA_CLIENT_FILE}: a Prisma delegate is reachable only from infrastructure (ADR-057)`);
        else if (layerOf(r)?.layer === "infrastructure") out.push(`${f.path} reaches ${r}: presentation never reaches infrastructure (ADR-057)`);
      }
    }
  }
  return out;
}
