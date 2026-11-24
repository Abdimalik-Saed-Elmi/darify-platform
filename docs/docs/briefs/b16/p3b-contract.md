# P3-B contract: giving an association a Cash & Bank account of its own

Builder P3-B, branch `spike/b16-p3b` (sukaan-api). For the web builder. No new endpoint, no new field in any
request or response: the web uses three calls that already exist. What changes is on the server (below).

Status of this file: the paths, bodies and messages are final. If anything moves I will say so at the top here.

## What the user does (two screens, one new field)

1. On the existing Cash & Bank screen, the administrator creates a new account for the association
   (for example "Daryeel Owners Association bank") with **Opening Balance 0**. Nothing changes on that screen.
2. On the association's screen, one new field, "Cash & Bank Account": a picker. Choosing an account and saving
   calls the PATCH below. From then on levy payments can be recorded, and they go into that account.

## 1. List the accounts that may be chosen

`GET /admin/financial/accounts`

- Existing endpoint, unchanged. Answers `{ success: true, data: Account[] }`: the Company's active, not deleted
  Cash & Bank Accounts. It never lists an account that already belongs to an association.
- Fields of each row the picker needs: `id`, `name`, `code`, `type`, `balance`, `bankName`, `accountNumber`.
- **Offer only the rows with `balance === 0`.** That is a convenience filter, not the rule. The rule is on the
  server and the PATCH is the judge: an account may be chosen only if it has never moved any money (see the
  refusals in section 2). An account with a zero balance that has had money in and out is still refused.
- Say on the picker, in words like these: "Choose an account that has never been used. Create one on Cash & Bank
  with an opening balance of 0 if there is none."

To show the account an association already has (its name beside the field):

`GET /admin/financial/accounts/:accountId` with the association's `moneyAccountId`.

- Existing endpoint, unchanged. Answers `{ success: true, data: Account }` (with its last 50 `transactions`).
- Needed because, once chosen, the account is the association's and **disappears from the list above**. Do not
  look for the current account in the list.
- 404 `{ success: false, error: "Cash & Bank Account not found" }` if the Company may not read Association
  Management.

The association's current account id is `data.moneyAccountId` (string or null) in the existing
`GET /admin/associations/:associationId` and in each row of `GET /admin/associations`.

Added after the ledger review (commit 3c6e533): if the web shows the association's account on the existing
account page, its Delete is refused by the server:
`DELETE /admin/financial/accounts/:accountId` answers 400
`{ "success": false, "error": "<account name> is an association's account; it cannot be deleted", "code": "ASSOCIATION_ACCOUNT_NOT_DELETABLE" }`.
Hide Delete for it if you can; otherwise show the `error` text.

## 2. Set it

`PATCH /admin/associations/:associationId`

Body (existing, strict: no other keys than the four this endpoint already takes):

```json
{ "moneyAccountId": "<24-hex Account id>" }
```

- 200 `{ success: true, data: <the association, as GET /admin/associations/:associationId answers it> }`,
  with `data.moneyAccountId` now the chosen id.
- `{ "moneyAccountId": null }` is still accepted and clears the field (the association then cannot receive levy
  payments until one is set again). Do not offer this in the interface unless asked: an account that has been the
  association's stays the association's, and never returns to the Company's list.

What is new on the server: the account is now checked **and taken into the association's Book at this moment**,
not at the first levy payment. So a wrong choice is refused here, on save, with the reason; and a right choice is
safe at once (no rent receipt, expense or transfer can go into it afterwards).

### Refusals

All refusals have the body `{ "success": false, "error": <see below> }`. This endpoint sends no `code` field for
its own rules; show the `error` text as it is. Only the Module refusals (403) carry a `code`.

| Status | `error` | When |
| --- | --- | --- |
| 400 | `"This Cash & Bank Account already holds Company money; an association banks into an account of its own"` | The account has (or has had) any money in it: a non-zero opening balance, any receipt, expense, transfer, or any other movement, or a non-zero balance. |
| 400 | `"This Cash & Bank Account already belongs to another association's Book"` | Another association has it. (It is not in the list, so this needs a stale screen.) |
| 400 | `"The association's Cash & Bank Account was not found"` | The id is unknown, deleted, or another Company's. |
| 400 | `"This Cash & Bank Account's Ledger Account is in another Book"` | Should not happen; show it as it is. |
| 400 | an object, not a string: `{ "formErrors": [...], "fieldErrors": { "moneyAccountId": ["Money account must be a valid id"] } }` | The body failed validation (not a 24-hex id, an unknown key, or an empty body: `formErrors: ["At least one field is required"]`). |
| 404 | `"Association not found"` | Unknown association, or another Company's. |
| 403 | Module refusal, with `code`: `MODULE_DISABLED`, `MODULE_READ_ONLY`, `MODULE_ACCESS_NOT_GRANTED` or `INSUFFICIENT_PERMISSIONS` | As on every `/admin/associations` route. |
| 500 | `"Failed to amend association"` | Anything unexpected. |

When a 400 is refused nothing is saved: the association keeps the account it had.

## 3. Then: record a levy payment (unchanged)

`POST /admin/associations/:associationId/levy-payments`, as today. The refusal
`"This association has no Cash & Bank Account to receive levies"` (400) now means only that the field in section 2
is empty: send the user to it.

One more refusal the payment can give, unchanged: `"Cash & Bank Account not found or inactive"` (400) if the
association's account was deactivated on the Cash & Bank screen.
