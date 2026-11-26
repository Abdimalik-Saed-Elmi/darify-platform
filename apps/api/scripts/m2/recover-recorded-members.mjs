/*
 * THE RECOVERY PROBE, 26 Nov 06:18 cycle.
 *
 * Question H asked whether a declared class must record its MEMBERS and not only their hash and
 * their count. The 05:18 cycle's answer was "a moved class can be detected and cannot be
 * diagnosed". This probe TESTS that claim rather than repeating it: the recorded membersSha is a
 * sha256 over the members' sorted `key|contentSha` lines, so IF the recorded members are a SUBSET
 * of the ones found today AND their content has not changed, the recorded set can be RECOVERED by
 * enumerating subsets of the recorded size and re-hashing. The search is over C(found, recorded).
 *
 * It is a probe, not a gate: it prints what it found and nothing is edited on its word.
 *
 *   node recover-recorded-members.mjs <comparator-report.json> <expected-differences.json>
 */
import fs from "node:fs";
import crypto from "node:crypto";

const [reportPath, expectedPath] = process.argv.slice(2);
const rep = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const exp = JSON.parse(fs.readFileSync(expectedPath, "utf8"));

// Mirrors expected-differences-judge.ts keyMatches() exactly.
const keyMatches = (pattern, key) => {
  const escape = (p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rx = new RegExp(
    `^${pattern
      .split("*")
      .map((wide) => wide.split("#").map(escape).join("[^/]*"))
      .join(".*")}$`,
  );
  return rx.test(key);
};

// Mirrors expected-differences-judge.ts sha256OfLines() exactly.
const sha256OfLines = (lines) =>
  crypto.createHash("sha256").update([...lines].sort().join(String.fromCharCode(10))).digest("hex");

const recordedKeys = Object.keys(exp.differences || {});
const out = {
  probe: "recover-recorded-members",
  takenAt: new Date().toISOString(),
  report: reportPath,
  expected: expectedPath,
  classes: [],
};

const combos = (arr, k) =>
  k === 0 ? [[]] : arr.flatMap((v, i) => combos(arr.slice(i + 1), k - 1).map((c) => [v, ...c]));

for (const changed of rep.judgement.classesChanged) {
  const cls = exp.classes[changed.name];
  const members = rep.differences
    .filter((d) => !recordedKeys.includes(d.key) && keyMatches(cls.keyPattern, d.key))
    .sort((a, b) => a.key.localeCompare(b.key));
  const lines = members.map((m) => `${m.key}|${m.contentSha}`);
  const row = {
    name: changed.name,
    reason: cls.reason,
    recordedSha: cls.membersSha,
    recordedCount: cls.members,
    foundCount: members.length,
    foundSha: sha256OfLines(lines),
    searched: 0,
    recovered: null,
    notRecovered: null,
  };
  for (const c of combos([...lines.keys()], cls.members)) {
    row.searched += 1;
    if (sha256OfLines(c.map((i) => lines[i])) === row.recordedSha) {
      row.recovered = c.map((i) => members[i].key);
      row.notRecovered = members.map((m) => m.key).filter((k) => !row.recovered.includes(k));
      break;
    }
  }
  out.classes.push(row);
}

out.summary = {
  classes: out.classes.length,
  recovered: out.classes.filter((c) => c.recovered).length,
  unrecovered: out.classes.filter((c) => !c.recovered).length,
};
console.log(JSON.stringify(out, null, 2));
process.exit(0);
