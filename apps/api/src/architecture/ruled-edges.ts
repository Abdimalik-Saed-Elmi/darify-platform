/**
 * Ruled edges: named, documented exceptions to the area rules in areas.ts.
 *
 * There is exactly ONE, and the test fails on a second (Q4-14; ADR-019 and ADR-041 amendments,
 * brief 6). It is not an allowlist entry: the allowlists record crossings that exist and must go.
 * A ruled edge is a crossing that was decided, through one named file, from named callers, until
 * Phase 1 task P1-L revisits the layering (docs/plans/PHASE-1-tasks.md).
 *
 * The edge: platform -> core, through `src/areas/core/person-identity.port.ts`. Platform's user
 * screens write login identity, and Person is core (ADR-003, ADR-026); ADR-019 says platform reads
 * nothing. The flip ("core reads nothing") was measured and needs about 41 exemptions (round 5
 * R5-B-1), so the port is the alternative.
 *
 * Callers ARE restricted (R5-P-2). Only the files below may import the port. A platform file that
 * imports it, or any other core file, fails the code check as an ordinary new crossing; any other
 * file that imports it fails `ruledEdgeFailures`. The list may only shrink: a caller that no longer
 * imports the port is stale and fails, and a caller that is not in DECIDED_CALLERS
 * (ruled-edge-decision.ts) fails as an addition (revision 4a). PRE_PORT_PLATFORM_TO_CORE is pinned
 * the same way, to DECIDED_PRE_PORT_PLATFORM_TO_CORE.
 *
 * This file is pure. The test supplies the source files.
 */
import type { Area } from "./areas";
import { analyseSource, type SourceFile } from "./code-check";
import { isCompositionRoot } from "./code-area-map";
import { DECIDED_CALLERS, DECIDED_FROM, DECIDED_PORT, DECIDED_PRE_PORT_PLATFORM_TO_CORE, DECIDED_TO } from "./ruled-edge-decision";

export interface RuledEdge {
  name: string;
  from: Area;
  to: Area;
  /** The one file on the `to` side that `from` may import. */
  port: string;
  /** The only files that may import the port. */
  callers: readonly string[];
  /** The only names the port may export: its surface is part of the decision. */
  exports: readonly string[];
  basis: string;
}

export const PERSON_IDENTITY_PORT = DECIDED_PORT;

export const RULED_EDGES: readonly RuledEdge[] = [
  {
    name: "Person identity port (Q4-14)",
    from: "platform",
    to: "core",
    port: PERSON_IDENTITY_PORT,
    callers: [
      "src/controller/admin/user/CompanyUsers.Controller.ts",
      "src/controller/global/user/UserController.ts",
      // Unmapped (no area) today, so the code check does not see it; listed here so the port's use
      // from it is checked anyway (round 5 R5-C-8, R5-P-3).
      "src/controller/admin/branch/BranchUsers.Controller.ts",
    ],
    exports: ["loginIdentityChanged", "loginProfilesChanged", "loginReleased"],
    basis:
      "ADR-019 amendment and ADR-041 amendment (2026-11-06, brief 6): the one named platform -> core port, " +
      "taken because the flip needs about 41 exemptions (round 5 R5-B-1). Revisited by Phase 1 task P1-L.",
  },
];

/**
 * The platform -> core crossings that existed before the port, frozen (revision 4). They are on the
 * shrink-only allowlists and are not ruled edges: each must go. A new platform -> core crossing
 * fails here even if someone adds it to an allowlist, so the port stays the only edge that grows.
 */
export const PRE_PORT_PLATFORM_TO_CORE: readonly string[] = [
  // code (known-code-violations.ts)
  "src/controller/admin/setting/CompanyProfileController.ts -> model:Document",
  "src/controller/admin/sms/SmsAdminController.ts -> model:Building",
  "src/controller/admin/user/CompanyUsers.Controller.ts -> model:Building",
  "src/controller/global/company/CompanyController.ts -> model:Document",
  "src/controller/global/settings/SettingsController.ts -> model:Ownership",
  "src/services/communication/communication-report.service.ts -> model:Building",
  // schema (known-violations.ts)
  "SmsBatch.building -> Building",
  "SmsMessage.building -> Building",
];

/** The one edge the decision allows. Anything else in RULED_EDGES is a second edge. */
const THE_ONE_EDGE = { from: DECIDED_FROM, to: DECIDED_TO, port: DECIDED_PORT } as const;

export interface RuledEdgeInput {
  edges: readonly RuledEdge[];
  files: readonly SourceFile[];
  areaOfFile: (path: string) => Area | undefined;
  /** Keys of every platform -> core crossing the checkers found (code and schema), allowlisted or not. */
  platformToCoreKeys: readonly string[];
  /** The frozen pre-port crossings; defaults to PRE_PORT_PLATFORM_TO_CORE (tests pass an edited copy). */
  prePort?: readonly string[];
}

function resolveImport(spec: string, fromPath: string, known: ReadonlySet<string>): string | undefined {
  let base: string;
  if (spec.startsWith("@/")) base = `src/${spec.slice(2)}`;
  else if (spec.startsWith("./") || spec.startsWith("../")) {
    const parts = fromPath.split("/").slice(0, -1);
    for (const seg of spec.split("/")) {
      if (seg === "..") parts.pop();
      else if (seg !== ".") parts.push(seg);
    }
    base = parts.join("/");
  } else return undefined;
  for (const candidate of [base, `${base}.ts`, `${base}/index.ts`, base.replace(/\.js$/, ".ts")]) {
    if (known.has(candidate)) return candidate;
  }
  return undefined;
}

/** Returns one line per broken condition of the ruled edge. Empty means the edge is as decided. */
export function ruledEdgeFailures(input: RuledEdgeInput): string[] {
  const out: string[] = [];
  const { edges, files, areaOfFile } = input;

  // 1. Exactly one edge, and it is the decided one.
  if (edges.length !== 1) {
    out.push(
      `There are ${edges.length} ruled edges; exactly one is allowed: platform -> core through ${PERSON_IDENTITY_PORT} ` +
        "(ADR-019 and ADR-041 amendments, Q4-14). A second edge is a new decision about the layering (Phase 1 task P1-L), not a test edit.",
    );
  }
  for (const e of edges) {
    if (e.from !== THE_ONE_EDGE.from || e.to !== THE_ONE_EDGE.to || e.port !== THE_ONE_EDGE.port) {
      out.push(`Ruled edge "${e.name}" (${e.from} -> ${e.to} through ${e.port}) is not the one decided edge (platform -> core through ${PERSON_IDENTITY_PORT}).`);
    }
    if (!e.basis.trim()) out.push(`Ruled edge "${e.name}" has no basis.`);
  }

  // 1b. The decided edge's callers are pinned to DECIDED_CALLERS: they may only shrink (revision 4a).
  const decidedEdges = edges.filter((e) => e.from === THE_ONE_EDGE.from && e.to === THE_ONE_EDGE.to && e.port === THE_ONE_EDGE.port);
  for (const e of decidedEdges) {
    for (const c of e.callers) {
      if (!DECIDED_CALLERS.includes(c)) {
        out.push(
          `Caller added to the ${e.name}: ${c} is in RULED_EDGES but not in DECIDED_CALLERS (ruled-edge-decision.ts). ` +
            "The caller list may only shrink; a new caller is a new decision (ADR-019 and ADR-041 amendments, Q4-14), not a test edit.",
        );
      }
    }
  }
  for (const c of DECIDED_CALLERS) {
    if (decidedEdges.length && !decidedEdges.some((e) => e.callers.includes(c))) {
      out.push(`Decided caller ${c} was removed from RULED_EDGES. Delete it from DECIDED_CALLERS in ruled-edge-decision.ts too, so it cannot come back.`);
    }
  }

  const known = new Set(files.map((f) => f.path));
  const byPath = new Map(files.map((f) => [f.path, f]));
  const importsOf = new Map<string, { target: string; line: number }[]>();
  const modelsOf = new Map<string, string[]>();
  const delegates = new Map([["person", "Person"]]);
  const ports = new Set(edges.map((e) => e.port));
  const portNames = edges.map((e) => e.port.replace(/^.*\//, "").replace(/\.ts$/, ""));
  const callerSet = new Set(edges.flatMap((e) => e.callers));
  // Parse only what the checks below read: platform and unmapped files (direct use and laundering),
  // the port and its callers, and any file that names a port.
  const relevant = (f: SourceFile) => {
    const a = areaOfFile(f.path);
    return a === "platform" || (!a && !isCompositionRoot(f.path)) || ports.has(f.path) || callerSet.has(f.path) || portNames.some((n) => f.text.includes(n));
  };
  for (const f of files) {
    if (!relevant(f)) continue;
    const facts = analyseSource(f.path, f.text, delegates);
    importsOf.set(
      f.path,
      facts.imports.flatMap((i) => {
        const target = resolveImport(i.spec, f.path, known);
        return target ? [{ target, line: i.line }] : [];
      }),
    );
    modelsOf.set(f.path, facts.models.map((m) => m.model));
  }

  for (const e of edges) {
    const port = byPath.get(e.port);
    if (!port) {
      out.push(`Ruled edge "${e.name}": the port ${e.port} does not exist.`);
      continue;
    }
    // 2. The port reaches nothing outside its own area, and exports only its decided surface.
    for (const i of importsOf.get(e.port) ?? []) {
      const a = areaOfFile(i.target);
      if (a !== e.to) out.push(`The port ${e.port}:${i.line} imports ${i.target} (${a ?? "unmapped"}); the port may import only ${e.to} code.`);
    }
    const exported = [...port.text.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)/gm)].map((m) => m[1]).sort();
    const decided = [...e.exports].sort();
    if (JSON.stringify(exported) !== JSON.stringify(decided)) {
      out.push(`The port ${e.port} exports [${exported.join(", ")}], but the decided surface is [${decided.join(", ")}]. Widening the port is a reviewed decision (ADR-019 amendment).`);
    }
    // 3. Only the named callers import the port, and every named caller does (shrink-only).
    for (const f of files) {
      const hits = (importsOf.get(f.path) ?? []).filter((i) => i.target === e.port);
      if (!hits.length) continue;
      if (f.path === e.port) continue;
      if (!e.callers.includes(f.path)) {
        out.push(
          `${f.path}:${hits[0].line} (${areaOfFile(f.path) ?? "unmapped"}) imports the ${e.name} at ${e.port}, but is not one of its named callers. ` +
            "A second platform -> core edge fails the build (ADR-019 and ADR-041 amendments).",
        );
      }
    }
    for (const c of e.callers) {
      if (!(importsOf.get(c) ?? []).some((i) => i.target === e.port)) {
        out.push(`Named caller ${c} no longer imports ${e.port}. Delete it from ruled-edges.ts (the caller list may only shrink).`);
      }
    }
    // 4. A caller reaches core only through the port, never Person directly, by delegate or raw collection name.
    for (const c of e.callers) {
      const f = byPath.get(c);
      if (!f) continue;
      for (const i of importsOf.get(c) ?? []) {
        if (i.target !== e.port && areaOfFile(i.target) === e.to) out.push(`Named caller ${c}:${i.line} imports ${i.target} (${e.to}); a caller may reach ${e.to} only through ${e.port}.`);
      }
    }
  }

  // 5. No platform file (and no named caller) touches Person except through the port.
  const callers = new Set(edges.flatMap((e) => e.callers));
  for (const f of files) {
    if (areaOfFile(f.path) !== "platform" && !callers.has(f.path)) continue;
    if ((modelsOf.get(f.path) ?? []).includes("Person")) out.push(`${f.path} uses the Person model directly; platform reaches Person only through ${PERSON_IDENTITY_PORT}.`);
    if (/core_persons/.test(f.text)) out.push(`${f.path} names the core_persons collection; platform reaches Person only through ${PERSON_IDENTITY_PORT}.`);
  }

  // 6. No platform file reaches core through unmapped files (a laundering path the code check cannot see).
  for (const f of files) {
    if (areaOfFile(f.path) !== "platform") continue;
    const seen = new Set<string>();
    const stack: string[][] = (importsOf.get(f.path) ?? []).filter((i) => !areaOfFile(i.target) && !isCompositionRoot(i.target)).map((i) => [f.path, i.target]);
    while (stack.length) {
      const chain = stack.pop()!;
      const cur = chain[chain.length - 1];
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const i of importsOf.get(cur) ?? []) {
        const a = areaOfFile(i.target);
        if (a === "core") out.push(`platform reaches core through unmapped files: ${[...chain, i.target].join(" -> ")}. Only ${PERSON_IDENTITY_PORT}, imported directly by a named caller, is allowed.`);
        else if (!a && !isCompositionRoot(i.target)) stack.push([...chain, i.target]);
      }
    }
  }

  // 7. The platform -> core crossings that predate the port may only shrink, and the frozen list is
  // pinned to DECIDED_PRE_PORT_PLATFORM_TO_CORE (revision 4a), so it cannot grow either.
  const prePort = input.prePort ?? PRE_PORT_PLATFORM_TO_CORE;
  for (const key of prePort) {
    if (!DECIDED_PRE_PORT_PLATFORM_TO_CORE.includes(key)) {
      out.push(
        `Entry added to PRE_PORT_PLATFORM_TO_CORE: ${key} is not one of the ${DECIDED_PRE_PORT_PLATFORM_TO_CORE.length} decided pre-port crossings ` +
          "(DECIDED_PRE_PORT_PLATFORM_TO_CORE, ruled-edge-decision.ts). The frozen list may only shrink; a new platform -> core crossing is not allowed (ADR-019 and ADR-041 amendments).",
      );
    }
  }
  for (const key of DECIDED_PRE_PORT_PLATFORM_TO_CORE) {
    if (!prePort.includes(key)) {
      out.push(`Decided pre-port crossing ${key} was removed from PRE_PORT_PLATFORM_TO_CORE. Delete it from DECIDED_PRE_PORT_PLATFORM_TO_CORE in ruled-edge-decision.ts too, so it cannot come back.`);
    }
  }
  for (const key of input.platformToCoreKeys) {
    if (!prePort.includes(key)) {
      out.push(`New platform -> core crossing: ${key}. The Person identity port is the only platform -> core edge (ADR-019 and ADR-041 amendments); allowlisting another one is not allowed.`);
    }
  }
  for (const key of prePort) {
    if (!input.platformToCoreKeys.includes(key)) out.push(`Pre-port platform -> core crossing ${key} no longer exists. Delete it from PRE_PORT_PLATFORM_TO_CORE (the list may only shrink).`);
  }
  return out;
}
