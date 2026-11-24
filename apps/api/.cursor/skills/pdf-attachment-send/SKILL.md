---
name: pdf-attachment-send
description: Validate PDF base64/buffers and attach to email or WhatsApp document sends. Use when sending PDF receipts, invoices, or WhatsApp documents from client-generated base64.
---

# PDF Attachment Send

Prefer: **frontend builds PDF** → base64 to API → validate → email/WhatsApp. Avoid heavy server PDFKit unless required.

## Validate

```typescript
function assertValidPdfBuffer(buf: Buffer) {
  if (buf.length < 5 || buf.subarray(0, 4).toString() !== "%PDF") {
    throw new Error("Invalid PDF");
  }
}

function parsePdfBase64(raw: string): Buffer {
  const cleaned = raw.replace(/^data:application\/pdf;base64,/, "");
  const buf = Buffer.from(cleaned, "base64");
  assertValidPdfBuffer(buf);
  return buf;
}

function sanitizePdfFilename(name: string): string {
  return (name || "document.pdf").replace(/[^\w.\-]+/g, "_").slice(0, 120);
}
```

Cap size (e.g. 10–15MB) before send.

## Send paths

- **SMTP**: nodemailer `attachments: [{ filename, content: buf, contentType: "application/pdf" }]`
- **WhatsApp Web**: `MessageMedia` from base64 + `sendWhatsAppWebDocument`

## Branding (optional)

Store per-tenant PDF colors/logo/footer in settings; frontend reads them when rendering — server only validates/sends.
