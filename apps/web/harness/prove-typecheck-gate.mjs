#!/usr/bin/env node
/**
 * THE PROOF THAT `harness/typecheck-gate.mjs` CAN FAIL. Run it after touching that gate.
 *
 * A gate that has only ever been seen to pass is not evidence of anything, so this plants each
 * fault the gate claims to catch and requires a refusal, then restores every file it touched and
 * checks the bytes are identical. Three plants, one per rule the gate declares:
 *
 *   A  AN ORDINARY TYPE ERROR in committed source. The baseline check.
 *   B  THE ORIGINAL FAULT, re-created: an input that comes from `.next/`, which a dev server
 *      generates. This is what made `tsc --noEmit` exit 2 on one machine and pass on another, and
 *      the gate must REFUSE rather than report the generated file's parse errors as if they were
 *      the code's.
 *   C  A SHRUNKEN CHECK: a directory of committed source left out of tsconfig.gate.json. A gate
 *      that quietly checks less than the code is the green-by-checking-less fault; it must refuse.
 *
 * Plant B is the one that matters most, because it is the only one that proves the gate cannot be
 * talked into answering differently on two machines with the same code.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..");
const GATE = path.join(here, "typecheck-gate.mjs");
const PROJECT = path.join(ROOT, "tsconfig.gate.json");
const VERDICT = path.join(
  process.env.TEMP || process.env.TMPDIR || "/tmp",
  "web-typecheck-gate",
  "typecheck-verdict.json",
);

const sha = (p) =>
  crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex").slice(0, 16);

function runGate() {
  let status = 0;
  let out = "";
  try {
    out = execFileSync(process.execPath, [GATE], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 128 * 1024 * 1024,
    });
  } catch (e) {
    status = e.status ?? 1;
    out = `${e.stdout || ""}${e.stderr || ""}`;
  }
  let verdict = null;
  try {
    verdict = JSON.parse(fs.readFileSync(VERDICT, "utf8"));
  } catch {
    /* a missing verdict is itself a result worth reporting */
  }
  return { status, out, verdict };
}

const VICTIM_TS = path.join(ROOT, "lib", "unit-order.ts");

const plants = [
  {
    name: "A  AN ORDINARY TYPE ERROR in committed source",
    victim: VICTIM_TS,
    wanted: "a refusal naming at least one type error",
    apply: (s) => `${s}\nconst __plantA: number = "not a number";\n`,
    ok: (r) => r.status !== 0 && (r.verdict?.errorCount ?? 0) > 0,
  },
  {
    name: "B  THE ORIGINAL FAULT: a dev-server-generated input, reached by IMPORT",
    victim: PROJECT,
    wanted: "a refusal that names the generated inputs, NOT a list of their parse errors",
    /*
     * The plant adds `next-env.d.ts` — which is exactly what tsconfig.json includes, and what this
     * gate's config deliberately leaves out. That file is gitignored, Next regenerates it, and it
     * contains `import "./.next/dev/types/routes.d.ts"`.
     *
     * The FIRST version of this plant added the glob `.next/dev/types/**` to `include` instead, and
     * the gate did not fire — correctly. `exclude: [".next"]` really does filter include globs, so
     * that plant never created a generated input and proved nothing. The leak only ever happens
     * through an IMPORT, which `exclude` cannot touch. Getting that wrong in the proof is the same
     * mistake the allowlist made in its declaration, so it is written down here rather than quietly
     * corrected.
     */
    apply: (s) => {
      const j = JSON.parse(s.replace(/^﻿/, ""));
      j.include = ["next-env.d.ts", ...j.include];
      return `${JSON.stringify(j, null, 2)}\n`;
    },
    ok: (r) =>
      r.status !== 0 &&
      (r.verdict?.generatedInputs?.length ?? 0) > 0 &&
      /come from \.next\//.test(r.verdict?.reason ?? ""),
  },
  {
    name: "C  A SHRUNKEN CHECK: committed source left out of the config",
    victim: PROJECT,
    wanted: "a refusal naming committed files that were not in the program",
    apply: (s) => {
      const j = JSON.parse(s.replace(/^﻿/, ""));
      j.include = j.include.filter((g) => !g.startsWith("hooks/"));
      return `${JSON.stringify(j, null, 2)}\n`;
    },
    ok: (r) =>
      r.status !== 0 &&
      (r.verdict?.unchecked?.length ?? 0) > 0 &&
      /NOT in the gate's program/.test(r.verdict?.reason ?? ""),
  },
];

console.log(`PROVING ${path.relative(ROOT, GATE)}\n`);

console.log("BASELINE (nothing planted)");
const base = runGate();
console.log(`  gate exit      : ${base.status}`);
console.log(`  pass           : ${base.verdict?.pass}`);
console.log(`  inputs checked : ${base.verdict?.inputCount}`);
console.log(`  from .next/    : ${base.verdict?.generatedInputs?.length ?? "?"}`);
if (base.status !== 0 || base.verdict?.pass !== true) {
  console.error(
    "\nBASELINE NOT CLEAN: the gate already refuses, so no plant below would prove anything.",
  );
  process.exit(2);
}

let caught = 0;
for (const p of plants) {
  const before = sha(p.victim);
  const original = fs.readFileSync(p.victim, "utf8");
  fs.writeFileSync(p.victim, p.apply(original));
  const r = runGate();
  fs.writeFileSync(p.victim, original);
  const after = sha(p.victim);
  const ok = p.ok(r);
  if (ok) caught++;
  console.log(`\nPLANT ${p.name}`);
  console.log(`  victim         : ${path.relative(ROOT, p.victim)}  sha256-16 ${before}`);
  console.log(`  wanted         : ${p.wanted}`);
  console.log(`  gate exit      : ${r.status}`);
  console.log(`  reason         : ${(r.verdict?.reason ?? "(none)").slice(0, 150)}`);
  if (r.verdict?.generatedInputs?.length)
    console.log(`  generated      : ${r.verdict.generatedInputs.slice(0, 3).join(", ")}`);
  if (r.verdict?.unchecked?.length)
    console.log(`  unchecked      : ${r.verdict.unchecked.slice(0, 3).join(", ")}`);
  if (typeof r.verdict?.errorCount === "number")
    console.log(`  errorCount     : ${r.verdict.errorCount}`);
  console.log(`  restored       : ${before === after ? "yes, byte-identical" : "*** NO ***"}`);
  console.log(`  ${ok ? "CAUGHT" : "*** HOLE: THE GATE DID NOT CATCH THIS ***"}`);
  if (before !== after) {
    console.error("\nA VICTIM WAS NOT RESTORED. Fix that before trusting anything above.");
    process.exit(2);
  }
}

console.log(`\nPLANTS CAUGHT: ${caught} of ${plants.length}`);
if (caught !== plants.length) {
  console.error("THE GATE HAS A HOLE. Do not trust a green typecheck run until this passes.");
  process.exit(1);
}
console.log("The gate fails when it should, and every file it touched is back exactly as it was.");
