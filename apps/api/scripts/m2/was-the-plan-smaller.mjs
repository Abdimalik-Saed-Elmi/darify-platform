/*
 * THE SECOND PROBE, 26 Nov 06:18 cycle - which of the two remaining explanations is it?
 *
 * The recovery probe showed the three moved classes recorded ONLY khadija.owner's requests and
 * that abdirahman.owner's are the ones that arrived. The source says abdirahman has SIXTEEN
 * ownerships all sharing one startDate - a bigger tie than khadija's - and he was created in the
 * same second as her, on 18 Nov. So the data did not move, and two explanations remain:
 *
 *   1. THE REQUEST PLAN GREW: abdirahman was not in the plan when the class was recorded.
 *   2. THE ORDER AGREED THEN: he was in the plan, and his tied rows happened to come back in the
 *      same order on both sides at recording time.
 *
 * They are separated WITHOUT re-running anything, from the committed declaration alone. Of the
 * lane's 47 classes, those whose recorded membersSha MATCHES today's found membership are classes
 * whose membership is unchanged since recording. If ANY of those matched classes has
 * abdirahman.owner among its members, he WAS in the request plan when the file was recorded - and
 * explanation 1 is out.
 *
 *   node was-the-plan-smaller.mjs <comparator-report.json> <expected-differences.json>
 */
import fs from "node:fs";
import crypto from "node:crypto";

const [reportPath, expectedPath] = process.argv.slice(2);
const rep = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const exp = JSON.parse(fs.readFileSync(expectedPath, "utf8"));

const keyMatches = (pattern, key) => {
  const escape = (p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `^${pattern.split("*").map((w) => w.split("#").map(escape).join("[^/]*")).join(".*")}$`,
  ).test(key);
};
const sha256OfLines = (lines) =>
  crypto.createHash("sha256").update([...lines].sort().join(String.fromCharCode(10))).digest("hex");

const recordedKeys = Object.keys(exp.differences || {});
const out = {
  probe: "was-the-plan-smaller",
  takenAt: new Date().toISOString(),
  recordedIndividualDifferences: recordedKeys.length,
  classesInFile: Object.keys(exp.classes).length,
  classesClaimingSomething: 0,
  classesMatchingRecordedSha: 0,
  matchedClassesMentioningAbdirahman: 0,
  matchedClassesMentioningKhadija: 0,
  examplesWithAbdirahman: [],
};

for (const [name, cls] of Object.entries(exp.classes)) {
  const members = rep.differences
    .filter((d) => !recordedKeys.includes(d.key) && keyMatches(cls.keyPattern, d.key))
    .sort((a, b) => a.key.localeCompare(b.key));
  if (!members.length) continue;
  out.classesClaimingSomething += 1;
  if (sha256OfLines(members.map((m) => `${m.key}|${m.contentSha}`)) !== cls.membersSha) continue;
  out.classesMatchingRecordedSha += 1;
  const abdi = members.filter((m) => m.key.includes("abdirahman.owner"));
  const khad = members.filter((m) => m.key.includes("khadija.owner"));
  if (abdi.length) {
    out.matchedClassesMentioningAbdirahman += 1;
    if (out.examplesWithAbdirahman.length < 5) {
      out.examplesWithAbdirahman.push({ class: name, abdirahmanMembers: abdi.length, totalMembers: members.length, firstKey: abdi[0].key });
    }
  }
  if (khad.length) out.matchedClassesMentioningKhadija += 1;
}

out.verdictOfTheProbe =
  out.matchedClassesMentioningAbdirahman > 0
    ? "EXPLANATION 1 IS OUT: abdirahman.owner is a member of classes whose recorded membersSha still matches, so he WAS in the request plan when the file was recorded."
    : "abdirahman.owner appears in NO class that still matches its recorded sha, which is consistent with the plan having grown - but it does not prove it.";

console.log(JSON.stringify(out, null, 2));
process.exit(0);
