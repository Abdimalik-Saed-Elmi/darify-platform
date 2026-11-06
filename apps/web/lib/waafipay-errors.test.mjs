// RC4 (docs/findings/TIER-2-deltas.md, release condition 3b): a refused
// WaafiPay approval never reads as paid, and AMOUNT_REFUSED is terminal.
// No test runner in this app; uses Node's built-in one (Node >= 22.6):
//   node --test --experimental-strip-types lib/waafipay-errors.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isWaafiPaymentSuccessful,
  isWaafiTerminalStatus,
  resolveWaafiOutcome,
} from "./waafipay-errors.ts";

// Stored answers that carry a provider "success" on a transaction that
// recorded nothing (the shapes the API writes; see TIER-2-deltas.md R5-A1-3).
const LEGACY_CALLBACK_APPROVED = {
  responseCode: "2001",
  responseMsg: "RCS_SUCCESS",
  params: { state: "APPROVED" },
};
const SIGNED_WEBHOOK_MAPPED_SUCCESS = {
  webhook: { event: "authorization" },
  mapped: { responseCode: "2001", params: { state: "SUCCESS" } },
};
const TOP_LEVEL_SUCCESS = { responseCode: "2001", state: "SUCCESS" };

test("COMPLETED is paid", () => {
  assert.equal(isWaafiPaymentSuccessful({ status: "COMPLETED" }), true);
  assert.equal(
    isWaafiPaymentSuccessful({
      status: "COMPLETED",
      responseCode: "2001",
      rawResponse: LEGACY_CALLBACK_APPROVED,
    }),
    true,
  );
});

test("a 2001/SUCCESS provider answer is not paid unless the status is COMPLETED", () => {
  for (const status of [
    "AMOUNT_REFUSED",
    "CANCELLED",
    "FAILED",
    "PROCESSING",
    "PENDING",
    "REFUNDED",
    undefined,
  ]) {
    for (const rawResponse of [
      LEGACY_CALLBACK_APPROVED,
      SIGNED_WEBHOOK_MAPPED_SUCCESS,
      TOP_LEVEL_SUCCESS,
    ]) {
      assert.equal(
        isWaafiPaymentSuccessful({ status, responseCode: "2001", rawResponse }),
        false,
        `status=${status} raw=${JSON.stringify(rawResponse)}`,
      );
    }
  }
});

test("AMOUNT_REFUSED resolves to its own terminal outcome, whatever the code", () => {
  for (const responseCode of ["2001", "", undefined, "5206", "5309", "5306"]) {
    assert.equal(
      resolveWaafiOutcome({ status: "AMOUNT_REFUSED", responseCode }),
      "amount_refused",
      `responseCode=${responseCode}`,
    );
  }
});

test("AMOUNT_REFUSED is a terminal status, so polling stops", () => {
  assert.equal(isWaafiTerminalStatus("AMOUNT_REFUSED"), true);
  for (const s of ["COMPLETED", "FAILED", "CANCELLED"]) {
    assert.equal(isWaafiTerminalStatus(s), true, s);
  }
  for (const s of ["PENDING", "PROCESSING", ""]) {
    assert.equal(isWaafiTerminalStatus(s), false, s);
  }
});

test("CANCELLED, FAILED and in-flight statuses keep their outcomes", () => {
  assert.equal(resolveWaafiOutcome({ status: "CANCELLED" }), "cancelled");
  assert.equal(
    resolveWaafiOutcome({ status: "CANCELLED", responseCode: "2001" }),
    "cancelled",
  );
  assert.equal(resolveWaafiOutcome({ status: "FAILED" }), "failed");
  assert.equal(
    resolveWaafiOutcome({ status: "FAILED", responseCode: "5309" }),
    "timeout",
  );
  assert.equal(
    resolveWaafiOutcome({ status: "FAILED", responseCode: "5310" }),
    "declined",
  );
  assert.equal(resolveWaafiOutcome({ status: "COMPLETED" }), null);
  assert.equal(resolveWaafiOutcome({ status: "PENDING" }), null);
  assert.equal(
    resolveWaafiOutcome({ status: "PROCESSING", responseCode: "2001" }),
    null,
  );
});
