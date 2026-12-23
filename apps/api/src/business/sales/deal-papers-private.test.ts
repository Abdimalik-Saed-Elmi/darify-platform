import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 9 integration (SA x AC, ADR-047(b)): a Deal's signed paper is stored PRIVATE through AC's
 * real upload, now that SA's stub of AC's interface is gone. The S3 client and the presigner are
 * MOCKED, as in src/lib/digitalocean-spaces.private.test.ts: nothing here reaches any network, the
 * endpoint is a `.invalid` host and the credentials are placeholders that are not keys. The golden
 * master never runs Spaces, so this is the check on these lines.
 */
const s3 = vi.hoisted(() => ({ sent: [] as Array<{ command: string; input: Record<string, any> }> }));

vi.mock("@aws-sdk/client-s3", () => {
  const command = (name: string) =>
    class {
      readonly __command = name;
      constructor(public input: Record<string, any>) {}
    };
  return {
    S3Client: class {
      async send(cmd: { __command: string; input: Record<string, any> }) {
        s3.sent.push({ command: cmd.__command, input: cmd.input });
        return {};
      }
    },
    PutObjectCommand: command("PutObject"),
    DeleteObjectCommand: command("DeleteObject"),
    GetObjectCommand: command("GetObject"),
    PutObjectAclCommand: command("PutObjectAcl"),
    CopyObjectCommand: command("CopyObject"),
  };
});
vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: vi.fn(async (_client: unknown, cmd: { input: { Bucket: string; Key: string } }, opts: { expiresIn: number }) =>
    `https://spaces.invalid/${cmd.input.Bucket}/${cmd.input.Key}?X-Amz-Expires=${opts.expiresIn}&X-Amz-Signature=mocked`),
}));
vi.mock("@/lib/prisma", () => ({ default: {} }));

type DealService = typeof import("./deal.service");
type Docs = typeof import("@/business/core/document/document.service");
type Spaces = typeof import("@/lib/digitalocean-spaces");
type FakeModule = typeof import("@/test-support/fake-prisma");
let deals: DealService;
let docs: Docs;
let spaces: Spaces;
let FakePrisma: FakeModule["FakePrisma"];

const C = "c0000000000000000000000c";
const BUILDING = "b00000000000000000000001";
const UNIT = "a00000000000000000000001";
const DEAL = "d00000000000000000000009";
const BUYER = "d00000000000000000000001";
const STAFF = "f00000000000000000000001";

beforeAll(async () => {
  // The Spaces module reads its configuration at load, so the environment is stubbed before the
  // modules are (re)loaded.
  vi.stubEnv("DO_SPACES_ENDPOINT", "https://spaces.invalid");
  vi.stubEnv("DO_SPACES_REGION", "test-1");
  vi.stubEnv("DO_SPACES_ACCESS_KEY_ID", "placeholder-not-a-key");
  vi.stubEnv("DO_SPACES_SECRET_ACCESS_KEY", "placeholder-not-a-secret");
  vi.stubEnv("DO_SPACES_BUCKET", "test-bucket");
  vi.resetModules();
  deals = await import("./deal.service");
  docs = await import("@/business/core/document/document.service");
  spaces = await import("@/lib/digitalocean-spaces");
  ({ FakePrisma } = await import("@/test-support/fake-prisma"));
});
afterAll(() => vi.unstubAllEnvs());
beforeEach(() => {
  s3.sent.length = 0;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

function world() {
  const fake = new FakePrisma();
  fake.seed("company", { id: C, currency: "USD", name: "Hodan Realty" });
  fake.seed("unit", { id: UNIT, companyId: C, unitNumber: "12A", floorNumber: 1, buildingId: BUILDING, isDeleted: false });
  fake.seed("person", { id: BUYER, companyId: C, name: "Ayaan Warsame", isDeleted: false });
  fake.seed("deal", { id: DEAL, companyId: C, unitId: UNIT, listingId: "b00000000000000000000002", buyerPersonId: BUYER, state: "RESERVED", depositMinor: 500_000, offerPriceMinor: 12_000_000 });
  return { fake, db: fake.asGlobalClient as unknown as Parameters<DealService["attachSignedPaper"]>[1] };
}

const paper = (originalname: string) =>
  ({ originalname, mimetype: "application/pdf", size: 1234, buffer: Buffer.from("%PDF-1.4"), fieldname: "file" }) as unknown as Express.Multer.File;

describe("deal papers are stored private (brief 9 integration, mocked S3)", () => {
  it("a signed transfer deed is uploaded with ACL private, under a key with no filename, and recorded as a PRIVATE Document served by a signed URL", async () => {
    const { fake, db } = world();
    const link = await deals.attachSignedPaper({ companyId: C, dealId: DEAL, kind: "TRANSFER_DEED", file: paper("transfer-deed-ayaan-warsame.pdf"), uploadedById: STAFF }, db);

    // One object went to storage, private, and its key says nothing about the paper or the buyer.
    expect(s3.sent.map((s) => s.command)).toEqual(["PutObject"]);
    const put = s3.sent[0].input;
    expect(put.ACL).toBe("private");
    expect(put.Key).toMatch(new RegExp(`^private/units/${C}/[A-Za-z0-9_-]{21}\\.pdf$`));
    for (const leak of ["transfer", "deed", "ayaan", "warsame"]) expect(String(put.Key).toLowerCase()).not.toContain(leak);
    expect(put.Metadata).not.toHaveProperty("original-name");
    expect(put.Metadata).not.toHaveProperty("document-type");
    expect(JSON.stringify(put.Metadata).toLowerCase()).not.toContain("warsame");

    // The Document carries the private marker and the filename-free locator, linked to the deal.
    expect(link).toMatchObject({ companyId: C, dealId: DEAL, kind: "TRANSFER_DEED", byUserId: STAFF });
    const [doc] = fake.all("document");
    expect(doc).toMatchObject({ id: link.documentId, companyId: C, unitId: UNIT, buildingId: BUILDING, type: "SALES_TRANSFER_DEED", visibility: docs.DOCUMENT_PRIVATE, url: `https://spaces.invalid/test-bucket/${put.Key}` });
    expect(String(doc.url)).not.toContain("warsame");

    // It is read only through a short-lived signed URL, never by its stored locator.
    const url = await docs.documentReadUrl(doc as { url: string; visibility: string | null });
    expect(url).toMatch(new RegExp(`^https://spaces\\.invalid/test-bucket/${put.Key}\\?X-Amz-Expires=${spaces.PRIVATE_URL_TTL_SECONDS}&X-Amz-Signature=mocked$`));
  });

  it("every paper kind is private: none of the eight is ever a public-read object", async () => {
    const { fake, db } = world();
    const { DEAL_PAPER_KINDS } = await import("./deal-rules");
    for (const kind of DEAL_PAPER_KINDS) await deals.attachSignedPaper({ companyId: C, dealId: DEAL, kind, file: paper(`${kind.toLowerCase()}-signed.pdf`), uploadedById: STAFF }, db);
    expect(s3.sent).toHaveLength(DEAL_PAPER_KINDS.length);
    expect(s3.sent.map((s) => s.input.ACL)).toEqual(DEAL_PAPER_KINDS.map(() => "private"));
    expect(fake.all("document").map((d) => d.visibility)).toEqual(DEAL_PAPER_KINDS.map(() => docs.DOCUMENT_PRIVATE));
  });
});
