import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import {
  drawStock,
  ensureStockOpened,
  getStockSummary,
  listStockBatches,
  newStockRecordId,
  openStock,
  receiveStock,
  setMissingBatchCost,
  STOCK_DRAW_SOURCE,
  stockIn,
  withStockTransaction,
  type StockItemRef,
} from "./stock.service";
import type { TransactionRunner } from "@/services/financial/cash-and-bank-posting.service";
import { planStockIn } from "./stock-rules";

/**
 * In-memory stand-in for the slice of Prisma the stock seam uses. Every call
 * yields to the event loop so concurrent work interleaves; `$transaction`
 * gives snapshot isolation and aborts the later writer with a write conflict,
 * as MongoDB does.
 */
type ItemDoc = {
  id: string;
  companyId: string;
  isDeleted: boolean;
  quantityOnHand: number;
  createdAt: Date;
  stockOpenedAt: Date | null;
};
type BatchDoc = {
  id: string;
  companyId: string;
  itemKind: string;
  itemId: string;
  source: string;
  receivedAt: Date;
  quantityReceived: number;
  quantityLeft: number;
  costPerUnit: number;
  costMissing: boolean;
  expiresAt: Date | null;
  reference: string | null;
  notes: string | null;
  recordedById: string | null;
  createdAt: Date;
};
type DrawDoc = {
  id: string;
  companyId: string;
  itemKind: string;
  itemId: string;
  batchId: string;
  quantity: number;
  costPerUnit: number;
  costMissing: boolean;
  sourceType: string;
  sourceId: string;
  drawnAt: Date;
};
type AccountDoc = {
  id: string;
  companyId: string;
  name: string;
  balance: number;
  isDeleted: boolean;
  isActive: boolean;
};
type AccountTxDoc = {
  id: string;
  companyId: string;
  accountId: string;
  amount: number;
  type: string;
  balanceAfter: number;
  referenceType?: string;
  referenceId?: string;
  description?: string;
};
type SupplierDoc = { id: string; companyId: string; name: string; isActive: boolean };
type State = {
  version: number;
  accounts: Map<string, AccountDoc>;
  accountTransactions: AccountTxDoc[];
  suppliers: SupplierDoc[];
  supplies: Map<string, ItemDoc>;
  products: Map<string, ItemDoc>;
  batches: BatchDoc[];
  draws: DrawDoc[];
};

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
let seq = 0;
const nextId = () => `id${String(++seq).padStart(4, "0")}`;
let clock = Date.parse("2026-10-01T00:00:00Z");
const now = () => new Date((clock += 1000));

const cloneState = (s: State): State => ({
  version: s.version,
  accounts: new Map([...s.accounts].map(([k, v]) => [k, { ...v }])),
  accountTransactions: s.accountTransactions.map((t) => ({ ...t })),
  suppliers: s.suppliers.map((x) => ({ ...x })),
  supplies: new Map([...s.supplies].map(([k, v]) => [k, { ...v }])),
  products: new Map([...s.products].map(([k, v]) => [k, { ...v }])),
  batches: s.batches.map((b) => ({ ...b })),
  draws: s.draws.map((d) => ({ ...d })),
});

const matches = (doc: object, where: Record<string, unknown>) =>
  Object.entries(where).every(([k, v]) => {
    const value = (doc as Record<string, unknown>)[k];
    if (v && typeof v === "object" && !(v instanceof Date)) {
      const cond = v as { in?: unknown[]; gt?: number };
      if (cond.in) return cond.in.includes(value);
      if (cond.gt !== undefined) return (value as number) > cond.gt;
    }
    return value === v;
  });

const applyData = (doc: Record<string, unknown>, data: Record<string, unknown>) => {
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === "object" && !(v instanceof Date)) {
      const op = v as { increment?: number; decrement?: number };
      if (op.increment !== undefined) doc[k] = (doc[k] as number) + op.increment;
      else if (op.decrement !== undefined) doc[k] = (doc[k] as number) - op.decrement;
    } else {
      doc[k] = v;
    }
  }
};

function makeClient(state: State, onWrite: () => void = () => {}) {
  const itemDelegate = (map: Map<string, ItemDoc>) => ({
    async findFirst(args: { where: Record<string, unknown> }) {
      await tick();
      const doc = [...map.values()].find((d) => matches(d, args.where));
      return doc ? { ...doc } : null;
    },
    async update(args: { where: { id: string }; data: Record<string, unknown> }) {
      await tick();
      const doc = map.get(args.where.id);
      if (!doc) throw new Error("Record to update not found");
      applyData(doc as unknown as Record<string, unknown>, args.data);
      onWrite();
      return { ...doc };
    },
  });

  return {
    account: {
      async findFirst(args: { where: Record<string, unknown> }) {
        await tick();
        const doc = [...state.accounts.values()].find((a) => matches(a, args.where));
        return doc ? { ...doc } : null;
      },
      async update(args: { where: { id: string }; data: Record<string, unknown> }) {
        await tick();
        const doc = state.accounts.get(args.where.id);
        if (!doc) throw new Error("Record to update not found");
        applyData(doc as unknown as Record<string, unknown>, args.data);
        onWrite();
        return { ...doc };
      },
    },
    accountTransaction: {
      async create(args: { data: Omit<AccountTxDoc, "id"> }) {
        await tick();
        const row = { ...args.data, id: nextId() };
        state.accountTransactions.push(row);
        onWrite();
        return { ...row };
      },
    },
    supplier: {
      async findFirst(args: { where: Record<string, unknown> }) {
        await tick();
        const doc = state.suppliers.find((x) => matches(x, args.where));
        return doc ? { ...doc } : null;
      },
    },
    inventoryItem: itemDelegate(state.supplies),
    saleProduct: itemDelegate(state.products),
    stockBatch: {
      async findMany(args: { where: Record<string, unknown> }) {
        await tick();
        return state.batches.filter((b) => matches(b, args.where)).map((b) => ({ ...b }));
      },
      async findFirst(args: { where: Record<string, unknown> }) {
        await tick();
        const doc = state.batches.find((b) => matches(b, args.where));
        return doc ? { ...doc } : null;
      },
      async create(args: { data: Omit<BatchDoc, "id" | "createdAt"> }) {
        await tick();
        const row: BatchDoc = {
          expiresAt: null,
          reference: null,
          notes: null,
          recordedById: null,
          ...args.data,
          id: (args.data as { id?: string }).id ?? nextId(),
          createdAt: now(),
        };
        state.batches.push(row);
        onWrite();
        return { ...row };
      },
      async update(args: { where: { id: string }; data: Record<string, unknown> }) {
        await tick();
        const doc = state.batches.find((b) => b.id === args.where.id);
        if (!doc) throw new Error("Record to update not found");
        applyData(doc as unknown as Record<string, unknown>, args.data);
        onWrite();
        return { ...doc };
      },
    },
    stockBatchDraw: {
      async findMany(args: { where: Record<string, unknown> }) {
        await tick();
        return state.draws.filter((d) => matches(d, args.where)).map((d) => ({ ...d }));
      },
      async createMany(args: { data: Omit<DrawDoc, "id">[] }) {
        await tick();
        for (const d of args.data) state.draws.push({ ...d, id: nextId() });
        onWrite();
        return { count: args.data.length };
      },
      async updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }) {
        await tick();
        let count = 0;
        for (const d of state.draws) {
          if (!matches(d, args.where)) continue;
          applyData(d as unknown as Record<string, unknown>, args.data);
          count++;
        }
        onWrite();
        return { count };
      },
    },
    // Records re-costed by setMissingBatchCost (none in these tests).
    stockAdjustment: {
      async findMany() {
        await tick();
        return [];
      },
    },
    inventoryUsage: {
      async updateMany() {
        await tick();
        return { count: 0 };
      },
    },
    // The books are not started here, so nothing posts (ticket 14 has its own tests).
    booksSettings: {
      async findFirst() {
        return null;
      },
    },
    journalEntry: {
      async findFirst() {
        return null;
      },
    },
  };
}

class FakeDb {
  state: State = {
    version: 0,
    accounts: new Map(),
    accountTransactions: [],
    suppliers: [],
    supplies: new Map(),
    products: new Map(),
    batches: [],
    draws: [],
  };
  attempts = 0;

  get direct() {
    return makeClient(this.state) as unknown as Prisma.TransactionClient;
  }

  readonly runner: TransactionRunner = {
    $transaction: async <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => {
      this.attempts++;
      const snapshot = cloneState(this.state);
      let wrote = false;
      const result = await work(
        makeClient(snapshot, () => {
          wrote = true;
        }) as unknown as Prisma.TransactionClient,
      );
      await tick();
      if (wrote && this.state.version !== snapshot.version) {
        throw Object.assign(new Error("Transaction failed due to a write conflict"), {
          code: "P2034",
        });
      }
      if (wrote) {
        snapshot.version = this.state.version + 1;
        this.state = snapshot;
      }
      return result;
    },
  };

  run<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return withStockTransaction(work, { client: this.runner });
  }

  addSupply(id: string, extra: Partial<ItemDoc> = {}): StockItemRef {
    this.state.supplies.set(id, {
      id,
      companyId: "c1",
      isDeleted: false,
      quantityOnHand: 0,
      createdAt: new Date("2025-01-01T00:00:00Z"),
      stockOpenedAt: null,
      ...extra,
    });
    return { companyId: "c1", kind: "SUPPLY", itemId: id };
  }

  addAccount(id: string, balance: number, extra: Partial<AccountDoc> = {}) {
    this.state.accounts.set(id, {
      id,
      companyId: "c1",
      name: id,
      balance,
      isDeleted: false,
      isActive: true,
      ...extra,
    });
  }

  addSupplier(id: string, extra: Partial<SupplierDoc> = {}) {
    this.state.suppliers.push({ id, companyId: "c1", name: id, isActive: true, ...extra });
  }

  /** The invariant: quantity on hand = Σ quantity left across the item's batches. */
  invariant(ref: StockItemRef) {
    const item = this.state.supplies.get(ref.itemId)!;
    const sum = this.state.batches
      .filter((b) => b.itemId === ref.itemId && b.itemKind === ref.kind)
      .reduce((s, b) => s + b.quantityLeft, 0);
    return { onHand: Math.round(item.quantityOnHand * 1e6) / 1e6, sum: Math.round(sum * 1e6) / 1e6 };
  }
}

const opening = (quantity: number, costPerUnit: number) => ({
  quantity,
  costPerUnit,
  receivedAt: new Date("2026-09-01T00:00:00Z"),
  costMissing: false,
});

const usage = () => ({ type: STOCK_DRAW_SOURCE.SUPPLY_USAGE, id: newStockRecordId() });

describe("openStock", () => {
  it("creates the first Stock Batch and sets quantity on hand from it", async () => {
    const db = new FakeDb();
    const ref = db.addSupply("s1");
    const batch = await db.run((tx) => openStock(tx, { ...ref, plan: opening(40, 2.5) }));

    expect(batch).toMatchObject({
      source: "OPENING",
      quantityReceived: 40,
      quantityLeft: 40,
      costPerUnit: 2.5,
      costMissing: false,
    });
    expect(db.state.supplies.get("s1")!.stockOpenedAt).toEqual(new Date("2026-09-01T00:00:00Z"));
    expect(db.invariant(ref)).toEqual({ onHand: 40, sum: 40 });
  });

  it("refuses to open an item twice", async () => {
    const db = new FakeDb();
    const ref = db.addSupply("s1");
    await db.run((tx) => openStock(tx, { ...ref, plan: opening(1, 1) }));
    await expect(db.run((tx) => openStock(tx, { ...ref, plan: opening(1, 1) }))).rejects.toThrow(
      "already",
    );
  });
});

describe("ensureStockOpened (existing Supplies)", () => {
  it("opens an existing Supply's quantity as one batch flagged cost missing", async () => {
    const db = new FakeDb();
    const ref = db.addSupply("old", { quantityOnHand: 17 });
    await db.run((tx) => ensureStockOpened(tx, ref));

    expect(db.state.batches).toHaveLength(1);
    expect(db.state.batches[0]).toMatchObject({
      source: "OPENING",
      quantityLeft: 17,
      costMissing: true,
      receivedAt: new Date("2025-01-01T00:00:00Z"),
    });
    expect(db.invariant(ref)).toEqual({ onHand: 17, sum: 17 });
  });

  it("is idempotent, even when two requests race", async () => {
    const db = new FakeDb();
    const ref = db.addSupply("old", { quantityOnHand: 5 });
    await Promise.all([
      db.run((tx) => ensureStockOpened(tx, ref)),
      db.run((tx) => ensureStockOpened(tx, ref)),
    ]);
    await db.run((tx) => ensureStockOpened(tx, ref));
    expect(db.state.batches).toHaveLength(1);
    expect(db.invariant(ref)).toEqual({ onHand: 5, sum: 5 });
  });

  it("makes no batch for an empty Supply but marks it opened", async () => {
    const db = new FakeDb();
    const ref = db.addSupply("empty");
    await db.run((tx) => ensureStockOpened(tx, ref));
    expect(db.state.batches).toHaveLength(0);
    expect(db.state.supplies.get("empty")!.stockOpenedAt).not.toBeNull();
  });
});

describe("receiveStock", () => {
  it("adds a new batch and raises quantity on hand", async () => {
    const db = new FakeDb();
    const ref = db.addSupply("s1");
    await db.run((tx) => openStock(tx, { ...ref, plan: opening(10, 2) }));
    const { batch, quantityOnHand } = await db.run((tx) =>
      receiveStock(tx, {
        ...ref,
        quantity: 12,
        costPerUnit: 3,
        receivedAt: new Date("2026-09-10T00:00:00Z"),
        expiresAt: new Date("2027-01-01T00:00:00Z"),
      }),
    );
    expect(batch).toMatchObject({ source: "STOCK_IN", quantityLeft: 12, costPerUnit: 3 });
    expect(batch.expiresAt).toEqual(new Date("2027-01-01T00:00:00Z"));
    expect(quantityOnHand).toBe(22);
    expect(db.invariant(ref)).toEqual({ onHand: 22, sum: 22 });
  });

  it("opens an existing Supply first, so its old stock is not lost", async () => {
    const db = new FakeDb();
    const ref = db.addSupply("old", { quantityOnHand: 4 });
    await db.run((tx) =>
      receiveStock(tx, { ...ref, quantity: 6, costPerUnit: 1, receivedAt: now() }),
    );
    expect(db.state.batches.map((b) => b.source)).toEqual(["OPENING", "STOCK_IN"]);
    expect(db.invariant(ref)).toEqual({ onHand: 10, sum: 10 });
  });

  it("requires a quantity above zero and a cost", async () => {
    const db = new FakeDb();
    const ref = db.addSupply("s1");
    await expect(
      db.run((tx) => receiveStock(tx, { ...ref, quantity: 0, costPerUnit: 1, receivedAt: now() })),
    ).rejects.toThrow("greater than zero");
    await expect(
      db.run((tx) => receiveStock(tx, { ...ref, quantity: 1, costPerUnit: -1, receivedAt: now() })),
    ).rejects.toThrow("Cost per unit");
  });
});

describe("drawStock", () => {
  async function stocked() {
    const db = new FakeDb();
    const ref = db.addSupply("s1");
    await db.run((tx) => openStock(tx, { ...ref, plan: opening(10, 2) }));
    await db.run((tx) =>
      receiveStock(tx, {
        ...ref,
        quantity: 5,
        costPerUnit: 3,
        receivedAt: new Date("2026-09-20T00:00:00Z"),
      }),
    );
    return { db, ref };
  }

  it("takes oldest batch first and records a draw per batch at its cost", async () => {
    const { db, ref } = await stocked();
    const source = usage();
    const result = await db.run((tx) =>
      drawStock(tx, { ...ref, quantity: 12, source, drawnAt: now() }),
    );

    expect(result.totalCost).toBe(26);
    expect(result.quantityOnHand).toBe(3);
    expect(db.state.draws.map((d) => [d.quantity, d.costPerUnit, d.sourceId])).toEqual([
      [10, 2, source.id],
      [2, 3, source.id],
    ]);
    expect(db.invariant(ref)).toEqual({ onHand: 3, sum: 3 });
  });

  it("takes only from a chosen batch", async () => {
    const { db, ref } = await stocked();
    const newer = db.state.batches.find((b) => b.source === "STOCK_IN")!;
    const result = await db.run((tx) =>
      drawStock(tx, { ...ref, quantity: 4, batchId: newer.id, source: usage(), drawnAt: now() }),
    );
    expect(result.allocations).toHaveLength(1);
    expect(db.state.batches.find((b) => b.id === newer.id)!.quantityLeft).toBe(1);
    expect(db.invariant(ref)).toEqual({ onHand: 11, sum: 11 });
  });

  it("rejects a draw the stock is not there for and changes nothing", async () => {
    const { db, ref } = await stocked();
    await expect(
      db.run((tx) => drawStock(tx, { ...ref, quantity: 16, source: usage(), drawnAt: now() })),
    ).rejects.toThrow("Not enough stock");
    expect(db.invariant(ref)).toEqual({ onHand: 15, sum: 15 });
    expect(db.state.draws).toHaveLength(0);
  });

  it("never sells the same stock twice when two draws race", async () => {
    const { db, ref } = await stocked();
    const results = await Promise.allSettled([
      db.run((tx) => drawStock(tx, { ...ref, quantity: 9, source: usage(), drawnAt: now() })),
      db.run((tx) => drawStock(tx, { ...ref, quantity: 9, source: usage(), drawnAt: now() })),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(db.invariant(ref)).toEqual({ onHand: 6, sum: 6 });
  });
});

describe("setMissingBatchCost", () => {
  it("sets an opening batch's missing cost once, and re-costs draws already taken from it", async () => {
    const db = new FakeDb();
    const ref = db.addSupply("old", { quantityOnHand: 8 });
    await db.run((tx) =>
      drawStock(tx, { ...ref, quantity: 3, source: usage(), drawnAt: now() }),
    );
    const batchId = db.state.batches[0].id;

    const batch = await db.run((tx) => setMissingBatchCost(tx, { ...ref, batchId, costPerUnit: 1.5 }));
    expect(batch).toMatchObject({ costPerUnit: 1.5, costMissing: false });
    expect(db.state.draws[0]).toMatchObject({ costPerUnit: 1.5, costMissing: false });

    await expect(
      db.run((tx) => setMissingBatchCost(tx, { ...ref, batchId, costPerUnit: 2 })),
    ).rejects.toThrow("already set");
  });
});

describe("getStockSummary", () => {
  it("lists batches oldest first with quantity on hand and stock value", async () => {
    const db = new FakeDb();
    const ref = db.addSupply("old", { quantityOnHand: 6 });
    await db.run((tx) =>
      receiveStock(tx, { ...ref, quantity: 4, costPerUnit: 2.5, receivedAt: now() }),
    );
    const summary = await getStockSummary(db.direct, ref);
    expect(summary.batches.map((b) => b.source)).toEqual(["OPENING", "STOCK_IN"]);
    expect(summary).toMatchObject({ quantityOnHand: 10, value: 10, costMissingQuantity: 6 });
    expect((await listStockBatches(db.direct, ref)).length).toBe(2);
  });
});

describe("invariant under a random sequence of Stock In and use", () => {
  it("quantity on hand always equals the sum of quantity left", async () => {
    const db = new FakeDb();
    const ref = db.addSupply("s1", { quantityOnHand: 3.3 });
    let rand = 42;
    const next = () => (rand = (rand * 16807) % 2147483647) / 2147483647;

    for (let i = 0; i < 40; i++) {
      const qty = Math.round(next() * 1000) / 100;
      if (next() < 0.5) {
        await db.run((tx) =>
          receiveStock(tx, { ...ref, quantity: qty || 0.1, costPerUnit: 1 + i, receivedAt: now() }),
        );
      } else {
        await db
          .run((tx) => drawStock(tx, { ...ref, quantity: qty || 0.1, source: usage(), drawnAt: now() }))
          .catch((err: Error) => {
            if (!/Not enough stock/.test(err.message)) throw err;
          });
      }
      const { onHand, sum } = db.invariant(ref);
      expect(onHand).toBe(sum);
      expect(onHand).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("stockIn (paid from a Cash & Bank Account)", () => {
  const plan = (over: Partial<Parameters<typeof planStockIn>[0]> = {}) =>
    planStockIn(
      {
        quantity: 1,
        inBuyingUnit: true,
        costPerUnit: 24,
        receivedAt: "2026-09-30",
        cashAndBankAccountId: "cash",
        now: new Date("2026-10-01T00:00:00Z"),
        ...over,
      },
      { buyingUnitSize: 12 },
    );

  async function setUp(balance = 100) {
    const db = new FakeDb();
    const ref = db.addSupply("s1");
    db.addAccount("cash", balance);
    await db.run((tx) => openStock(tx, { ...ref, plan: opening(0, 0) }));
    return { db, ref };
  }

  it("adds the batch (12 base units at $2) and pays $24 out of the account in one transaction", async () => {
    const { db, ref } = await setUp(100);
    const attemptsBefore = db.attempts;
    const result = await db.run((tx) =>
      stockIn(tx, { ...ref, plan: plan({ expiresAt: "2027-01-01" }), recordedById: "u1" }),
    );

    expect(db.attempts - attemptsBefore).toBe(1);
    expect(result.quantityOnHand).toBe(12);
    expect(result.batch).toMatchObject({
      source: "STOCK_IN",
      quantityReceived: 12,
      quantityLeft: 12,
      costPerUnit: 2,
      totalCost: 24,
      paidFromAccountId: "cash",
      supplierId: null,
      enteredQuantity: 1,
      enteredInBuyingUnit: true,
      enteredCostPerUnit: 24,
      expiresAt: new Date("2027-01-01"),
    });
    expect(db.state.accounts.get("cash")!.balance).toBe(76);
    expect(db.state.accountTransactions).toEqual([
      expect.objectContaining({
        accountId: "cash",
        type: "DEBIT",
        amount: 24,
        balanceAfter: 76,
        referenceType: "STOCK_IN",
        referenceId: result.batch.id,
      }),
    ]);
    expect(result.cashAndBankTransactionId).toBe(db.state.accountTransactions[0].id);
    expect(result.batch.cashAndBankTransactionId).toBe(result.cashAndBankTransactionId);
    expect(db.invariant(ref)).toEqual({ onHand: 12, sum: 12 });
  });

  it("refuses to overdraw the account, and then neither stock nor money moves", async () => {
    const { db, ref } = await setUp(20);
    await expect(db.run((tx) => stockIn(tx, { ...ref, plan: plan() }))).rejects.toThrow(
      "Insufficient balance",
    );
    expect(db.state.accounts.get("cash")!.balance).toBe(20);
    expect(db.state.accountTransactions).toHaveLength(0);
    expect(db.state.batches.filter((b) => b.source === "STOCK_IN")).toHaveLength(0);
    expect(db.invariant(ref)).toEqual({ onHand: 0, sum: 0 });
  });

  it("rolls the payment back when the stock side fails", async () => {
    const db = new FakeDb();
    db.addAccount("cash", 100);
    const ref = { companyId: "c1", kind: "SUPPLY" as const, itemId: "missing" };
    await expect(db.run((tx) => stockIn(tx, { ...ref, plan: plan() }))).rejects.toThrow(
      "Supply not found",
    );
    expect(db.state.accounts.get("cash")!.balance).toBe(100);
    expect(db.state.accountTransactions).toHaveLength(0);
  });

  it("refuses an inactive account or another Company's", async () => {
    const { db, ref } = await setUp();
    db.addAccount("old", 500, { isActive: false });
    db.addAccount("theirs", 500, { companyId: "c2" });
    for (const id of ["old", "theirs"]) {
      await expect(
        db.run((tx) => stockIn(tx, { ...ref, plan: plan({ cashAndBankAccountId: id }) })),
      ).rejects.toThrow("Cash & Bank Account not found");
    }
    expect(db.state.batches.filter((b) => b.source === "STOCK_IN")).toHaveLength(0);
  });

  it("records an optional Supplier, and refuses an unknown or inactive one", async () => {
    const { db, ref } = await setUp();
    db.addSupplier("sup1");
    db.addSupplier("gone", { isActive: false });
    const { batch } = await db.run((tx) =>
      stockIn(tx, { ...ref, plan: plan({ supplierId: "sup1" }) }),
    );
    expect(batch.supplierId).toBe("sup1");
    for (const id of ["gone", "nope"]) {
      await expect(
        db.run((tx) => stockIn(tx, { ...ref, plan: plan({ supplierId: id }) })),
      ).rejects.toThrow("Supplier not found");
    }
    expect(db.state.accounts.get("cash")!.balance).toBe(76);
  });

  it("a free ($0) Stock In adds stock and moves no money", async () => {
    const { db, ref } = await setUp();
    const result = await db.run((tx) => stockIn(tx, { ...ref, plan: plan({ costPerUnit: 0 }) }));
    expect(result.cashAndBankTransactionId).toBeNull();
    expect(result.quantityOnHand).toBe(12);
    expect(db.state.accountTransactions).toHaveLength(0);
    expect(db.state.accounts.get("cash")!.balance).toBe(100);
  });

  it("two Stock Ins paid from one account at once both land", async () => {
    const { db, ref } = await setUp(100);
    await Promise.all([
      db.run((tx) => stockIn(tx, { ...ref, plan: plan() })),
      db.run((tx) => stockIn(tx, { ...ref, plan: plan() })),
    ]);
    expect(db.state.accounts.get("cash")!.balance).toBe(52);
    expect(db.invariant(ref)).toEqual({ onHand: 24, sum: 24 });
  });
});
