#!/usr/bin/env node
// This package's build: every config it exports must import and must be a non-empty flat-config
// array. An ESLint config that throws on import makes `lint` exit non-zero for the wrong reason,
// and an empty array makes it exit zero having checked nothing.
const problems = [];

for (const name of ["./base.mjs", "./node.mjs", "./next.mjs"]) {
  try {
    const mod = await import(name);
    const cfg = mod.default;
    if (!Array.isArray(cfg)) problems.push(`${name}: default export is not an array`);
    else if (cfg.length === 0)
      problems.push(`${name}: default export is an empty array - it would check nothing`);
  } catch (e) {
    problems.push(`${name}: does not import: ${e.message}`);
  }
}

if (problems.length) {
  for (const p of problems) process.stderr.write(`@sukaan/eslint-config: ${p}\n`);
  process.exit(1);
}
process.stderr.write("@sukaan/eslint-config: 3 configs valid\n");
