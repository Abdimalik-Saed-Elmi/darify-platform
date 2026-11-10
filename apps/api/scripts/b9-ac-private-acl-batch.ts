/**
 * Brief 9 AC (ADR-047(b) F1, R6-H-6): switch objects that were uploaded public-read to private.
 *
 * WRITTEN, NOT RUN. Nobody has run this against any bucket or database. It defaults to a DRY RUN
 * that changes nothing, and it acts only with BOTH `--apply` AND `--confirm-bucket <name>` equal to
 * the bucket this process is configured for (DO_SPACES_BUCKET). Read the dry run's output first.
 *
 * What it does, per Document in scope that is not yet private (the plan is src/lib/private-acl-plan.ts):
 *   1. PutObjectAcl `private` on the object at the Document's `url`;
 *   2. with `--rekey`: copy the object to a new key with no filename (`private/units/<owner>/<nanoid>.<ext>`),
 *      with the `original-name` metadata dropped, and repoint `Document.url` to it;
 *   3. set `Document.visibility = "PRIVATE"`, so every reader signs its URL (core documentReadUrl).
 *   4. with `--rekey --delete-old`: delete the old key, only after the row points at the new one.
 * The ACL is switched before the row is updated, so a failure part-way leaves a dead link (the
 * reader still uses the raw URL), never a public object marked private. Re-running is safe: rows
 * already PRIVATE are skipped.
 *
 * Scopes (`--scope`, default `title`):
 *   title                 TITLE_* Documents, and any Document a TitleEvidence row points at;
 *   sales                 title, plus SALES_* (sale agreements and transfer deeds);
 *   all-but-public-types  ADR-047(b)'s batch: every Document except logos. NOT sufficient for F1 on its
 *                         own: tenant identity files and other uploads stored outside Document rows are
 *                         not read here (see docs/briefs/b9/AC-report.md, the estimate).
 * `--company <id>` limits it to one Company. `--out <file>` writes the plan and results as JSON.
 *
 * Usage (from the repo root; NOT to be run until the human decides):
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/b9-ac-private-acl-batch.ts
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/b9-ac-private-acl-batch.ts --scope sales --rekey
 *   ... --apply --confirm-bucket <bucket>          (acts)
 */
import "dotenv/config";
import fs from "fs";
import { PrismaClient } from "@prisma/client";
import { configuredBucket, copyToPrivateKey, deleteFile, fileUrlForKey, setObjectAcl } from "../src/lib/digitalocean-spaces";
import { planAclChanges, summarisePlan, type AclScope } from "../src/lib/private-acl-plan";

const arg = (flag: string) => {
  const i = process.argv.indexOf(flag);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const has = (flag: string) => process.argv.includes(flag);

async function main() {
  const scope = (arg("--scope") ?? "title") as AclScope;
  if (!["title", "sales", "all-but-public-types"].includes(scope)) throw new Error(`Unknown --scope ${scope}`);
  const apply = has("--apply");
  const rekey = has("--rekey");
  const deleteOld = has("--delete-old");
  const companyId = arg("--company");
  const out = arg("--out");
  const bucket = configuredBucket();

  if (deleteOld && !rekey) throw new Error("--delete-old needs --rekey");
  if (apply) {
    if (!bucket.configured) throw new Error("Refusing --apply: DigitalOcean Spaces is not configured in this environment");
    const confirm = arg("--confirm-bucket");
    if (!confirm || confirm !== bucket.bucket) {
      throw new Error(`Refusing --apply: pass --confirm-bucket ${bucket.bucket} to confirm the bucket this run acts on`);
    }
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");

  const prisma = new PrismaClient();
  try {
    const where = { isDeleted: false, ...(companyId ? { companyId } : {}) };
    const [rows, evidence] = await Promise.all([
      prisma.document.findMany({ where, select: { id: true, companyId: true, type: true, url: true, visibility: true, unitId: true } }),
      prisma.titleEvidence.findMany({ where: { documentId: { not: null }, ...(companyId ? { companyId } : {}) }, select: { documentId: true } }),
    ]);
    const evidenceDocumentIds = new Set(evidence.flatMap((e) => (e.documentId ? [e.documentId] : [])));
    const plan = planAclChanges(rows, { scope, evidenceDocumentIds, bucketUrlPrefix: fileUrlForKey(""), rekey });

    console.log(`${apply ? "APPLY" : "DRY RUN (nothing changed)"}: bucket ${bucket.bucket} at ${bucket.endpoint}, scope ${scope}${companyId ? `, company ${companyId}` : ""}${rekey ? ", rekey" : ""}${deleteOld ? ", delete-old" : ""}`);
    console.log(JSON.stringify(summarisePlan(plan), null, 2));

    const results: Array<{ id: string; ok: boolean; newUrl?: string; error?: string }> = [];
    if (apply) {
      const rowOf = new Map(rows.map((r) => [r.id, r]));
      for (const a of plan) {
        if (a.action !== "make-private") continue;
        const row = rowOf.get(a.id)!;
        try {
          await setObjectAcl(a.url, "private");
          let url = a.url;
          if (a.rekey) url = await copyToPrivateKey(a.url, row.companyId, row.unitId ? "unit" : "company");
          await prisma.document.update({ where: { id: a.id }, data: { visibility: "PRIVATE", url } });
          if (a.rekey && deleteOld) {
            const del = await deleteFile(a.url);
            if (!del.success) throw new Error(`row repointed, but the old object was not deleted: ${del.error}`);
          }
          results.push({ id: a.id, ok: true, ...(url !== a.url ? { newUrl: url } : {}) });
        } catch (error) {
          results.push({ id: a.id, ok: false, error: error instanceof Error ? error.message : String(error) });
        }
      }
      console.log(`applied: ${results.filter((r) => r.ok).length} ok, ${results.filter((r) => !r.ok).length} failed`);
    }
    if (out) fs.writeFileSync(out, JSON.stringify({ scope, apply, rekey, deleteOld, bucket: bucket.bucket, plan, results }, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
