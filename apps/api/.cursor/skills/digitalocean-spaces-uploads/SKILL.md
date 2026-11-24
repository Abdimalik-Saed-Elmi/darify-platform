---
name: digitalocean-spaces-uploads
description: Upload files to DigitalOcean Spaces via AWS S3 SDK, multer memory storage, MIME validation, signed URLs, and delete. Use when adding DO Spaces, S3-compatible uploads, file middleware, or document storage.
---

# DigitalOcean Spaces Uploads

S3-compatible object storage with Express multer (memory) → server-side `PutObject`.

## Env

```env
DO_SPACES_ENDPOINT=https://fra1.digitaloceanspaces.com
DO_SPACES_REGION=fra1
DO_SPACES_ACCESS_KEY_ID=
DO_SPACES_SECRET_ACCESS_KEY=
DO_SPACES_BUCKET=your-bucket
```

## Dependencies

```bash
npm i @aws-sdk/client-s3 @aws-sdk/s3-request-presigner multer nanoid
npm i -D @types/multer
```

## Client setup

```typescript
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const configured = Boolean(process.env.DO_SPACES_ACCESS_KEY_ID && process.env.DO_SPACES_SECRET_ACCESS_KEY);

const s3 = configured
  ? new S3Client({
      endpoint: process.env.DO_SPACES_ENDPOINT,
      region: process.env.DO_SPACES_REGION || "fra1",
      credentials: {
        accessKeyId: process.env.DO_SPACES_ACCESS_KEY_ID!,
        secretAccessKey: process.env.DO_SPACES_SECRET_ACCESS_KEY!,
      },
      forcePathStyle: true,
    })
  : null;
```

## Upload flow

1. Multer `memoryStorage()` + size limit + `fileFilter` by MIME / field name
2. Optional magic-byte content validation middleware
3. `uploadFile(file, ownerId, docType, metadata)`:
   - If Spaces not configured → return `fallback://filename` (dev-safe) or fail hard in prod
   - Validate extension/size against a **project-specific** `DOCUMENT_TYPES` map
   - Key: `{context}/{ownerId}/{docType}/{nanoid}-{safeName}`
   - `PutObjectCommand` with `ContentType`, optional `ACL: "public-read"`, metadata
   - Public URL: `${endpoint}/${bucket}/${key}` (or CDN)

## API to expose

| Function | Notes |
|----------|-------|
| `uploadFile` | Buffer from multer |
| `deleteFile(fileUrl)` | Parse key from URL → `DeleteObjectCommand` |
| `generateSignedUrl(fileUrl, expiresIn=3600)` | Private objects |
| `validateFile(file, documentType)` | Ext + size |

## Multer middleware pattern

```typescript
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => { /* allowlist MIME by fieldname */ },
});

export const singleFileUpload = upload.single("file");
export const anyDocumentsUpload = upload.any();
```

Mount `fileUploadErrorHandler` after routes that use multer (MulterError → 400 JSON).

## Checklist

- [ ] Env vars + graceful missing-creds behavior
- [ ] Project `DOCUMENT_TYPES` (do not copy aviation/property types blindly)
- [ ] Public vs private ACL decision
- [ ] Gitignore nothing needed for uploads (buffers only)
- [ ] Prefer magic-byte checks for PDFs/images on sensitive uploads
