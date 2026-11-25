// THE INSTRUMENT BEHIND RULE 3 OF scripts/check-no-skipped-gates.mjs. It decides nothing.
//
// The check starts a gate task's own command with
//
//   NODE_OPTIONS=--require <this file>   GATE_EVIDENCE_DIR=<a fresh directory>   GATE_EVIDENCE_PKG=<the package>
//
// and every Node process in that task's tree - the tool, the wrapper script, the children either of
// them spawns - loads this file first. It writes one line when it starts ("an instrumented process
// existed") and one line for each distinct file under the package directory that the process opens
// or reads through `fs`. gate-evidence-hooks.mjs, registered below, adds the files the process loads
// as ES modules, which never pass through `fs`. Whether any of those paths is a SOURCE file, and
// whether that amounts to the task having checked something, is the check's decision, not this
// file's: an instrument that also judged would be a second place for the rule to be wrong.
//
// It must never change what the task does. Every hook calls straight through to the original with
// the original arguments, and every failure of the instrument itself is swallowed - a probe that
// cannot write produces no evidence, which the check reports as "could not tell" (exit 2), and that
// is the correct reading of a broken instrument.
//
// WHAT IT CANNOT SEE, stated here because the check's header repeats it as a limit of the rule:
// a read made by anything that is not Node's `fs` - a native binary, a Rust or Go toolchain, a
// shell built-in. A task made only of those leaves no line at all.
"use strict";
const DIR = process.env.GATE_EVIDENCE_DIR;
const PKG = process.env.GATE_EVIDENCE_PKG;
if (DIR && PKG) {
  try {
    install();
  } catch {
    /* no evidence is the honest output of an instrument that could not start */
  }
}

function install() {
  const fs = require("node:fs");
  const path = require("node:path");
  const { isMainThread, threadId } = require("node:worker_threads");

  const append = fs.appendFileSync; // captured before anything is wrapped
  const fold = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
  const pkgPrefix = fold(path.resolve(PKG)) + path.sep;

  // DEPTH: 0 for a process the task's own command line started, 1 for its children, and so on. The
  // check does not count a depth-0 process touching its own entry script - `node wrapper.mjs`
  // loading wrapper.mjs is the task starting, not the task checking - so each line carries both.
  //
  // A worker thread (Node's own module-hooks thread is one, and on Node 22 it is the thread that
  // actually reads an imported file) has no argv of its own, so the main thread leaves its depth
  // and entry in the environment under its pid, and a worker of the same pid takes them from there.
  let myDepth, entry;
  const self = (process.env.GATE_EVIDENCE_SELF ?? "").split("|");
  if (!isMainThread && self[0] === String(process.pid)) {
    myDepth = Number(self[1]) || 0;
    entry = self.slice(2).join("|") || null;
  } else {
    myDepth = Number(process.env.GATE_EVIDENCE_DEPTH ?? 0) || 0;
    entry = process.argv[1] ? path.resolve(process.argv[1]) : null;
    process.env.GATE_EVIDENCE_DEPTH = String(myDepth + 1);
    process.env.GATE_EVIDENCE_SELF = [process.pid, myDepth, entry ?? ""].join("|");
  }

  const log = path.join(DIR, `p-${process.pid}-${threadId}.jsonl`);
  append(log, JSON.stringify({ alive: true, pid: process.pid, depth: myDepth, entry }) + "\n");

  const seen = new Set();
  function note(p) {
    try {
      if (typeof p === "number" || p == null) return; // a file descriptor names nothing
      let s;
      if (typeof p === "string") s = p;
      else if (Buffer.isBuffer(p)) s = p.toString();
      else if (p instanceof URL) s = require("node:url").fileURLToPath(p);
      else return;
      const abs = path.resolve(s);
      const key = fold(abs);
      if (!key.startsWith(pkgPrefix) || seen.has(key)) return;
      seen.add(key);
      append(log, JSON.stringify({ file: abs, depth: myDepth, entry }) + "\n");
    } catch {
      /* never let the instrument change the task */
    }
  }

  const wrap = (obj, name) => {
    const original = obj?.[name];
    if (typeof original !== "function") return;
    const wrapped = function (p, ...rest) {
      note(p);
      return original.call(this, p, ...rest);
    };
    Object.defineProperty(wrapped, "name", { value: original.name });
    for (const k of Object.getOwnPropertySymbols(original)) wrapped[k] = original[k]; // util.promisify.custom
    obj[name] = wrapped;
  };
  for (const name of ["readFileSync", "readFile", "openSync", "open", "createReadStream"])
    wrap(fs, name);
  for (const name of ["readFile", "open"]) wrap(fs.promises, name);

  const mod = require("node:module");
  mod.syncBuiltinESMExports(); // so `import { readFileSync } from "node:fs"` gets the wrapped one

  // ES modules are loaded by the runtime, not through `fs`, so they need the loader's own hook.
  // Main thread only: a worker shares the registration or has none, and either way its `fs` reads
  // are still recorded above.
  if (isMainThread && typeof mod.register === "function") {
    try {
      mod.register(
        require("node:url").pathToFileURL(path.join(__dirname, "gate-evidence-hooks.mjs")),
        {
          data: { dir: DIR, pkg: PKG, pid: process.pid, depth: myDepth, entry },
        },
      );
    } catch {
      /* without it, ES-module loads go unrecorded; `fs` reads still are */
    }
  }
}
