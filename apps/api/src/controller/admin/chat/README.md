# Admin AI Chat API

## Endpoint

- `POST /api/v1/admin/chat/query`

This endpoint accepts a natural-language analytics question, generates a safe query plan with Gemini, executes allowlisted read-only Prisma queries, and returns an AI-formatted answer.

## Request

```json
{
  "message": "What are today's sales?",
  "context": {
    "timezone": "Africa/Nairobi",
    "branchId": "optional-branch-object-id"
  }
}
```

## Response

```json
{
  "success": true,
  "answer": "Today's sales are ...",
  "intent": "sales_summary",
  "dataPreview": {
    "period": {
      "from": "2026-03-31T00:00:00.000Z",
      "to": "2026-04-01T00:00:00.000Z"
    },
    "salesCount": 14,
    "totalSales": 2890
  },
  "meta": {
    "tookMs": 482,
    "model": "gemini-flash-latest"
  }
}
```

## Supported Intents

- `sales_summary`
- `top_products`
- `top_customers`
- `inventory_alerts`
- `recent_transactions`
- `revenue_breakdown`

## Security Rules

- Company scope is enforced from authenticated `req.user.companyId`.
- Query execution is server-side and allowlisted (no raw SQL execution).
- Read-only Prisma operations only.
- Date ranges and limits are bounded for safety.

## Required Environment Variables

- `GEMINI_API_KEY` (required for this feature at runtime)
- `GEMINI_MODEL` (optional, defaults to `gemini-flash-latest`)
