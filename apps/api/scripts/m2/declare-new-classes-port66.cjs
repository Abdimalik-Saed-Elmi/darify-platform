// node merge-classes.js <recorded.json> <expected.json> <reasons.json>
// Adds ONLY the classes named in reasons.json (taken from the recorded file, membersSha untouched); refuses to overwrite an existing class.
const fs = require('fs');
const [rec, exp, rsn] = process.argv.slice(2);
const R = JSON.parse(fs.readFileSync(rec, 'utf8'));
const raw = fs.readFileSync(exp, 'utf8');
const E = JSON.parse(raw);
const reasons = JSON.parse(fs.readFileSync(rsn, 'utf8'));
for (const [name, r] of Object.entries(reasons)) {
  if (!(name in R.classes)) throw new Error('not recorded: ' + name);
  if (name in E.classes) throw new Error('already declared: ' + name);
  E.classes[name] = { reason: r.reason, keyPattern: R.classes[name].keyPattern, membersSha: R.classes[name].membersSha, members: R.classes[name].members, cause: r.cause, needsReviewer: true };
  console.log('declared', R.classes[name].members, name);
}
const eol = raw.includes('\r\n') ? '\r\n' : '\n';
fs.writeFileSync(exp, JSON.stringify(E, null, 2).replace(/\n/g, eol) + eol);
