/** #227: which lost insert is handed to the retry runner. The engine is fixed to PostgreSQL; no database. */
import { describe, expect, it, vi } from "vitest";
vi.mock("./db-provider", () => ({ usePostgres: true }));
import { throwIfTransactionIsLost } from "./lost-insert";

const transaction = {};
const client = { $transaction: () => undefined };
const violation = (...target: string[]) => Object.assign(new Error("Unique constraint failed"), { code: "P2002", meta: { target } });
const thrownBy = (db: unknown, err: unknown) => {
  try {
    throwIfTransactionIsLost(db, err, "postingKey");
  } catch (thrown) {
    return thrown;
  }
  return null;
};

describe("throwIfTransactionIsLost", () => {
  it("turns the named constraint into a write conflict, keeping the violation as its cause", () => {
    const lost = violation("posting_key");
    expect(thrownBy(transaction, lost)).toMatchObject({ code: "P2034", cause: lost });
  });
  it.each([["another column", violation("receipt_number")], ["a wider key that holds the column", violation("company_id", "posting_key")], ["no unique violation", new Error("posting_key is empty")]])("throws anything else as it came: %s", (_what, err) => {
    expect(thrownBy(transaction, err)).toBe(err);
  });
  it("returns outside a transaction", () => {
    expect(thrownBy(client, violation("posting_key"))).toBeNull();
  });
});
