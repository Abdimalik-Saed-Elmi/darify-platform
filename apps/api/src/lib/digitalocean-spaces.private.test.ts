import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Brief 9 AC (R6-H-6, ADR-047(b), CONTRACT-REVIEW 24): the private upload option, with the S3
 * client MOCKED. Nothing here reaches any network: the S3Client and the presigner are replaced, and
 * the endpoint is a `.invalid` host with placeholder credentials that are not keys. The golden
 * master never runs Spaces, so this is the only check on these lines.
 */
const s3 = vi.hoisted(() => ({
  sent: [] as Array<{ command: string; input: Record<string, any> }>,
  fail: null as null | (() => never),
}));

vi.mock("@aws-sdk/client-s3", () => {
  const command = (name: string) =>
    class {
      readonly __command = name;
      constructor(public input: Record<string, any>) {}
    };
  return {
    S3Client: class {
      async send(cmd: { __command: string; input: Record<string, any> }) {
        if (s3.fail) s3.fail();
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
  getSignedUrl: vi.fn(async (_client: unknown, cmd: { __command: string; input: { Bucket: string; Key: string } }, opts: { expiresIn: number }) => {
    if (s3.fail) s3.fail();
    return `https://spaces.invalid/${cmd.input.Bucket}/${cmd.input.Key}?X-Amz-Expires=${opts.expiresIn}&X-Amz-Signature=mocked`;
  }),
}));

type Spaces = typeof import("./digitalocean-spaces");
type Docs = typeof import("@/business/core/document/document.service");
let spaces: Spaces;
let docs: Docs;

const file = (originalname: string, mimetype = "image/jpeg") =>
  ({ originalname, mimetype, size: 2048, buffer: Buffer.from("not really a jpeg"), fieldname: "file" }) as unknown as Express.Multer.File;

const COMPANY = "0000000000000000000000c0";

beforeAll(async () => {
  vi.stubEnv("DO_SPACES_ENDPOINT", "https://spaces.invalid");
  vi.stubEnv("DO_SPACES_REGION", "test-1");
  vi.stubEnv("DO_SPACES_ACCESS_KEY_ID", "placeholder-not-a-key");
  vi.stubEnv("DO_SPACES_SECRET_ACCESS_KEY", "placeholder-not-a-secret");
  vi.stubEnv("DO_SPACES_BUCKET", "test-bucket");
  vi.resetModules();
  spaces = await import("./digitalocean-spaces");
  docs = await import("@/business/core/document/document.service");
});
afterAll(() => vi.unstubAllEnvs());
beforeEach(() => {
  s3.sent.length = 0;
  s3.fail = null;
});

describe("private upload (brief 9 AC, mocked S3)", () => {
  it("title evidence is uploaded with ACL private, and its key holds no part of the filename", async () => {
    const logs = [vi.spyOn(console, "log").mockImplementation(() => {}), vi.spyOn(console, "warn").mockImplementation(() => {})];
    const r = await spaces.uploadFile(file("passport-ahmed-warsame.jpg"), COMPANY, "IDENTITY_CARD", {
      name: "passport-ahmed-warsame.jpg",
      uploadedBy: "000000000000000000000a5e",
      context: "unit",
      companyId: COMPANY,
      visibility: "private",
    });
    expect(r.success).toBe(true);
    const put = s3.sent.find((s) => s.command === "PutObject")!;
    expect(put.input.ACL).toBe("private");
    expect(put.input.Key).toMatch(new RegExp(`^private/units/${COMPANY}/[A-Za-z0-9_-]{21}\\.jpg$`));
    for (const leak of ["passport", "ahmed", "warsame", "identity"]) expect(put.input.Key.toLowerCase()).not.toContain(leak);
    // the object metadata comes back as x-amz-meta-* to anyone holding a (signed) URL
    expect(put.input.Metadata).not.toHaveProperty("original-name");
    expect(put.input.Metadata).not.toHaveProperty("document-type");
    expect(JSON.stringify(put.input.Metadata).toLowerCase()).not.toContain("ahmed");
    // the stored URL is the object's locator, with the same filename-free key
    expect(r.document!.fileUrl).toBe(`https://spaces.invalid/test-bucket/${put.input.Key}`);
    expect(r.document!.visibility).toBe("private");
    // and the filename is not written to the server log either
    const logged = JSON.stringify(logs.flatMap((s) => s.mock.calls)).toLowerCase();
    expect(logged).not.toContain("ahmed");
    logs.forEach((s) => s.mockRestore());
  });

  it("a public upload (every PM upload) is unchanged: public-read, the filename in the key and metadata", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const r = await spaces.uploadFile(file("lease scan.pdf", "application/pdf"), "lease-1", "OTHER", { name: "lease scan.pdf", context: "lease", companyId: COMPANY });
    expect(r.success).toBe(true);
    const put = s3.sent.find((s) => s.command === "PutObject")!;
    expect(put.input.ACL).toBe("public-read");
    expect(put.input.Key).toMatch(/^leases\/lease-1\/other\/[A-Za-z0-9_-]{21}-lease_scan\.pdf$/);
    expect(put.input.Metadata["original-name"]).toBe("lease scan.pdf");
    expect(r.document!.visibility).toBeUndefined();
  });

  it("a private upload still validates the file type", async () => {
    const r = await spaces.uploadFile(file("evil.exe", "application/octet-stream"), COMPANY, "IDENTITY_CARD", { name: "x", visibility: "private" });
    expect(r.success).toBe(false);
    expect(s3.sent).toHaveLength(0);
  });

  it("generatePrivateFileKey keeps only a cleaned extension", () => {
    expect(spaces.generatePrivateFileKey("c1", "my id card.JPEG", "unit")).toMatch(/^private\/units\/c1\/[A-Za-z0-9_-]{21}\.jpeg$/);
    expect(spaces.generatePrivateFileKey("c1", "noext", "company")).toMatch(/^private\/companies\/c1\/[A-Za-z0-9_-]{21}$/);
  });
});

describe("signed at read (brief 9 AC, mocked presigner)", () => {
  const stored = "https://spaces.invalid/test-bucket/private/units/c1/abcdefghijklmnopqrstu.jpg";

  it("a private Document is served by a signed URL with the short expiry; a public one by its stored URL", async () => {
    const signed = await docs.documentReadUrl({ url: stored, visibility: "PRIVATE" });
    expect(signed).toBe(`${stored}?X-Amz-Expires=${spaces.PRIVATE_URL_TTL_SECONDS}&X-Amz-Signature=mocked`);
    expect(spaces.PRIVATE_URL_TTL_SECONDS).toBeLessThanOrEqual(900);
    const pub = "https://spaces.invalid/test-bucket/units/c1/other/x-photo.jpg";
    expect(await docs.documentReadUrl({ url: pub, visibility: null })).toBe(pub);
    expect(await docs.documentReadUrl({ url: pub })).toBe(pub);
  });

  it("if signing fails the reader gets null, never the stored URL of a private object", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    s3.fail = () => {
      throw new Error("presigner down");
    };
    expect(await docs.documentReadUrl({ url: stored, visibility: "PRIVATE" })).toBeNull();
  });

  it("signDocumentUrls signs a list, and can drop `visibility` to keep a response's shape", async () => {
    const list = [
      { id: "a", url: stored, visibility: "PRIVATE", name: "n" },
      { id: "b", url: "https://spaces.invalid/test-bucket/units/c1/other/b.jpg", visibility: null, name: "m" },
    ];
    const kept = await docs.signDocumentUrls(list);
    expect(kept[0].url).toContain("X-Amz-Signature=mocked");
    expect(kept[1].url).toBe(list[1].url);
    const shaped = await docs.signDocumentUrls(list, { keepVisibility: false });
    // the field order of the original row is kept: `visibility` goes, `url` stays where it was
    expect(Object.keys(shaped[0])).toEqual(["id", "url", "name"]);
  });
});

describe("the ACL-change helpers the batch script uses (mocked S3)", () => {
  it("setObjectAcl sends PutObjectAcl private on the object's key", async () => {
    await spaces.setObjectAcl("https://spaces.invalid/test-bucket/units/c1/identity_card/x-passport-ahmed.jpg", "private");
    expect(s3.sent).toEqual([{ command: "PutObjectAcl", input: { Bucket: "test-bucket", Key: "units/c1/identity_card/x-passport-ahmed.jpg", ACL: "private" } }]);
  });

  it("copyToPrivateKey copies to a filename-free private key and replaces the metadata", async () => {
    const url = await spaces.copyToPrivateKey("https://spaces.invalid/test-bucket/units/c1/identity_card/x-passport-ahmed.jpg", "c1", "unit");
    const copy = s3.sent[0];
    expect(copy.command).toBe("CopyObject");
    expect(copy.input).toMatchObject({ Bucket: "test-bucket", ACL: "private", MetadataDirective: "REPLACE", CopySource: "test-bucket/units/c1/identity_card/x-passport-ahmed.jpg" });
    expect(copy.input.Key).toMatch(/^private\/units\/c1\/[A-Za-z0-9_-]{21}\.jpg$/);
    expect(copy.input.Metadata).not.toHaveProperty("original-name");
    expect(url).toBe(`https://spaces.invalid/test-bucket/${copy.input.Key}`);
  });
});
