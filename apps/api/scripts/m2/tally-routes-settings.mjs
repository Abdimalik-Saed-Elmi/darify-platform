// Computes the README's four route numbers from a comparator report's OWN fields.
// M2 lane `m2-settings` - the README's four route numbers (compared / identical / declared / unreached), computed from
// a comparator report's OWN fields: routeTable.readRoutes, perRequest, coverage and judgement.unexpected.
//   node tally-routes-settings.mjs <comparator-report.json> ...
import fs from "node:fs";
for (const p of process.argv.slice(2)) {
  const r = JSON.parse(fs.readFileSync(p, "utf8"));
  const routes = r.routeTable.readRoutes;
  const byRoute = new Map(routes.map((x) => [x, { requests: 0, diffs: 0 }]));
  for (const q of r.perRequest) { const e = byRoute.get(q.route); e.requests++; e.diffs += q.differences; }
  const reached = routes.filter((x) => byRoute.get(x).requests > 0);
  const identical = reached.filter((x) => byRoute.get(x).diffs === 0);
  const differing = reached.filter((x) => byRoute.get(x).diffs > 0);
  const undeclared = r.judgement.unexpected.length;
  console.log(`## ${p.split(/[\\/]/).pop()}  verdict=${r.verdict}  lane=${r.lane}`);
  console.log(`read routes enumerated (routeTable.readRoutes): ${routes.length}`);
  console.log(`compared (reached by >=1 request plan): ${reached.length}   coverage.unplanned=${JSON.stringify(r.coverage.unplanned)} coverage.foreign=${JSON.stringify(r.coverage.foreign)} comparisons=${r.coverage.comparisons}`);
  console.log(`identical (every request 0 differences after the declared normalisation): ${identical.length}`);
  console.log(`declared to a reviewer (>=1 difference, every one declared; judgement.unexpected=${undeclared}): ${differing.length}`);
  console.log(`unreached: ${routes.length - reached.length}`);
  for (const x of routes) console.log(`  ${byRoute.get(x).diffs === 0 ? "identical" : "declared "}  ${x}  requests=${byRoute.get(x).requests} differences=${byRoute.get(x).diffs}`);
}
