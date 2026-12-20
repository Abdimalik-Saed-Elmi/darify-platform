/*
 * Data import, step 2: the report a person reads. Counts, model and column names only.
 */
import { KINDS, type Kind } from "./plan";
import type { Report, Result, Status } from "./run";

const LINE = "-".repeat(78);
const plural = (n: number, unit: string) =>
  n === 1
    ? `1 ${unit.replace(/^entries$/, "entry").replace(/s$/, "")}`
    : `${n.toLocaleString("en-US")} ${unit}`;

function detail(result: Result): string {
  if (result.status === "COULD NOT RUN") return `${result.label}: could not run (${result.why})`;
  const names = Object.entries(result.names ?? {})
    .map(([name, n]) => (result.kind === "field" ? `${name} (${plural(n, "rows")})` : name))
    .join(", ");
  return `${result.label}: ${plural(result.found ?? 0, KINDS[result.kind].unit)}${names && `: ${names}`}`;
}

export function readable(report: Report): string {
  const { results } = report;
  const out: string[] = [
    "CHECK OF THE SOURCE DATA (it only reads)",
    LINE,
    `Database:    ${report.database}`,
    `Server:      ${report.hostKind}, reading from ${report.readsFrom}`,
    `Login:       ${report.login}`,
    `Started:     ${report.startedAt}, took ${report.seconds} seconds`,
    "",
    "ROWS READ, PER COLLECTION",
  ];
  for (const [collection, rows] of Object.entries(report.rowsRead).sort(([a], [b]) =>
    a < b ? -1 : 1,
  ))
    out.push(
      `  ${collection.padEnd(40)} ${
        rows === null ? "could not be read" : rows.toLocaleString("en-US").padStart(12)
      }${report.notThere.includes(collection) ? "  (no such collection)" : ""}`,
    );
  out.push("", "RESULTS", LINE);

  const kinds = Object.keys(KINDS) as Kind[];
  const recorded = kinds.filter((k) => "forTheRecord" in KINDS[k]);
  for (const kind of kinds.filter((k) => !recorded.includes(k))) {
    const mine = results.filter((r) => r.kind === kind);
    if (!mine.length) continue;
    const bad = mine.filter((r) => r.status !== "OK");
    const status: Status = bad.some((r) => r.status === "COULD NOT RUN")
      ? "COULD NOT RUN"
      : bad.length
        ? "NEEDS A DECISION"
        : "OK";
    out.push(`[${status}]`.padEnd(19) + `${KINDS[kind].title} (${plural(mine.length, "checks")})`);
    for (const result of bad) out.push(`    ${detail(result)}`);
  }

  out.push("", "FOR THE RECORD (already decided, nothing to do)", LINE);
  for (const kind of recorded) {
    const mine = results.filter((r) => r.kind === kind);
    const shown = mine.filter((r) => r.found !== 0);
    if (!mine.length) continue;
    const failed = shown.some((r) => r.status === "COULD NOT RUN") ? "[COULD NOT RUN] " : "";
    out.push(`${failed}${KINDS[kind].title}: ${shown.length ? "" : "none"}`.trimEnd());
    for (const result of shown) out.push(`    ${detail(result)}`);
  }
  const unguarded = results.filter((r) => r.sourceHasIndex === false);
  out.push(
    `Values that must be unique and that the source database does not itself guard: ${unguarded.length}`,
  );
  for (const result of unguarded) out.push(`    ${result.label}`);

  out.push("", "NOT COUNTED HERE", LINE);
  for (const { what, why } of report.leftOut) out.push(`${what}: ${why}`);

  const tally = (status: Status) => results.filter((r) => r.status === status).length;
  out.push(
    "",
    LINE,
    `Checks: ${results.length}.  OK: ${tally("OK")}.  Needs a decision: ${tally("NEEDS A DECISION")}.  ` +
      `Could not run: ${tally("COULD NOT RUN")}.`,
    `RESULT: ${report.verdict} (exit code ${report.exitCode})`,
  );
  return `${out.join("\n")}\n`;
}
