// The ES-module half of scripts/gate-evidence-probe.cjs: read that file's header first.
//
// A file loaded with `import` never passes through `fs`, so the probe's wrappers cannot see it, and
// `node --test ./src/money.test.mjs` - a gate task in this repository - would look like a process
// that touched nothing. Node's loader calls `load` once per module; this records the path and hands
// the load straight on, unchanged.
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve, sep } from "node:path";

let state = null;
const seen = new Set();
const fold = (p) => (process.platform === "win32" ? p.toLowerCase() : p);

export function initialize(data) {
  state = {
    ...data,
    prefix: fold(resolve(data.pkg)) + sep,
    log: join(data.dir, `h-${data.pid}.jsonl`),
  };
}

export function load(url, context, nextLoad) {
  try {
    if (state && url.startsWith("file:")) {
      const abs = resolve(fileURLToPath(url));
      const key = fold(abs);
      if (key.startsWith(state.prefix) && !seen.has(key)) {
        seen.add(key);
        appendFileSync(
          state.log,
          JSON.stringify({ file: abs, depth: state.depth, entry: state.entry, esm: true }) + "\n",
        );
      }
    }
  } catch {
    /* never let the instrument change the task */
  }
  return nextLoad(url, context);
}
