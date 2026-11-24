#!/usr/bin/env node
// A config-only package still has to be able to fail. This is this package's build: every base it
// ships must parse and must declare the options the apps rely on. `strict` silently absent would
// weaken 1,015 api files and 960 web files at once.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REQUIRED = {
  strict: true,
  skipLibCheck: true,
  esModuleInterop: true,
  forceConsistentCasingInFileNames: true,
};
const problems = [];

for (const name of ["base.json", "node.json", "next.json"]) {
  const path = resolve(HERE, name);
  let json;
  try {
    // tsconfig files carry comments in the wild; strip line comments before parsing.
    json = JSON.parse(readFileSync(path, "utf8").replace(/^\s*\/\/.*$/gm, ""));
  } catch (e) {
    problems.push(`${name}: does not parse: ${e.message}`);
    continue;
  }
  const co = json.compilerOptions ?? {};
  if (name === "base.json") {
    for (const [k, v] of Object.entries(REQUIRED)) {
      if (co[k] !== v)
        problems.push(
          `base.json: compilerOptions.${k} must be ${v}, found ${JSON.stringify(co[k])}`,
        );
    }
  } else if (json.extends !== "./base.json") {
    problems.push(`${name}: must extend ./base.json, found ${JSON.stringify(json.extends)}`);
  }
}

if (problems.length) {
  for (const p of problems) process.stderr.write(`@sukaan/tsconfig: ${p}\n`);
  process.exit(1);
}
process.stderr.write("@sukaan/tsconfig: 3 bases valid\n");
