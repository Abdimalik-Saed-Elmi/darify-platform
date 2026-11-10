// ----- brief 9 SW -----
// ADR-043: EntitlementChange is append-only. "The architecture test forbids update, upsert and delete
// calls on the EntitlementChange delegate anywhere in the code." Contract §4 gives this rule to SW, in
// an SW block; it is a file of its own so it does not touch GU's checker.
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./load-repo";

const THIS_FILE = "src/architecture/entitlement-change-append-only.test.ts";

/** One line per forbidden use: a mutating call on the delegate, or the collection named outside the schema. */
export function appendOnlyFailures(files: readonly { path: string; text: string }[]): string[] {
  const out: string[] = [];
  const mutate = /\bentitlementChange\s*(?:\?\.|!\.|\.)\s*(update|updateMany|upsert|delete|deleteMany)\b/g;
  const computed = /\[\s*["'`]entitlementChange["'`]\s*\]\s*(?:\?\.|!\.|\.)\s*(update|updateMany|upsert|delete|deleteMany)\b/g;
  const collection = /["'`]platform_entitlement_changes["'`]/g;
  for (const f of files) {
    const lineOf = (i: number) => f.text.slice(0, i).split("\n").length;
    for (const re of [mutate, computed]) for (const m of f.text.matchAll(re)) out.push(`${f.path}:${lineOf(m.index!)} calls ${m[1]} on EntitlementChange, which is append-only (ADR-043)`);
    // The raw collection name is allowed only in the area register (and the schema, which is not a .ts file).
    if (f.path !== "src/architecture/area-register.ts") for (const m of f.text.matchAll(collection)) out.push(`${f.path}:${lineOf(m.index!)} names EntitlementChange's collection: raw access could rewrite the append-only log (ADR-043)`);
  }
  return out;
}

function allSourceFiles(): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.name.endsWith(".ts")) {
        const rel = path.relative(REPO_ROOT, abs).split(path.sep).join("/");
        if (rel !== THIS_FILE) out.push({ path: rel, text: fs.readFileSync(abs, "utf8") });
      }
    }
  };
  walk(path.join(REPO_ROOT, "src"));
  walk(path.join(REPO_ROOT, "scripts"));
  return out;
}

describe("brief 9 SW: EntitlementChange is append-only (ADR-043)", { timeout: 120_000 }, () => {
  it("no file in src or scripts, tests included, updates, upserts or deletes it, or touches its collection raw", () => {
    const failures = appendOnlyFailures(allSourceFiles());
    expect(failures, failures.join("\n")).toEqual([]);
  });

  it("the one writer only creates it (the rule is not vacuous)", () => {
    const writer = allSourceFiles().find((f) => f.path === "src/areas/platform/entitlements/entitlement.service.ts")!;
    expect(writer.text).toMatch(/entitlementChange\.create\(/);
  });

  it("fails on each forbidden form", () => {
    const bad = [
      "await tx.entitlementChange.update({ where: { id }, data: { reason: 'x' } });",
      "await prisma.entitlementChange.updateMany({});",
      "await db.entitlementChange.upsert({});",
      "await db.entitlementChange?.delete({ where: { id } });",
      "await db.entitlementChange!.deleteMany({});",
      "await (db as any)['entitlementChange'].update({});",
      "await db.$runCommandRaw({ delete: 'platform_entitlement_changes', deletes: [] });",
    ];
    for (const text of bad) expect(appendOnlyFailures([{ path: "src/x.ts", text }]), text).toHaveLength(1);
    expect(appendOnlyFailures([{ path: "src/x.ts", text: "await tx.entitlementChange.create({ data }); await tx.entitlementChange.findMany({});" }])).toEqual([]);
  });
});
// ----- end brief 9 SW -----
