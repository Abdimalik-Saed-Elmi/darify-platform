import { describe, expect, it } from "vitest";
import { leaseTermRent, rentAfterDiscount } from "../../../web/lib/lease-discount";
import { periodRentAmount, resolveLeasePeriodRent } from "./lease-period";
import { billedUnder, discountGivenOn, leaseRentForPeriod, leaseTermMonths, withRentDiscountNote, type DiscountHistory, type RentedLease } from "./lease-rent";

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const month = (n: number, dayOfMonth = 1) => new Date(Date.UTC(2027, n, dayOfMonth));
const lease = (over: Partial<RentedLease> = {}): RentedLease => ({ rentAmount: 500, startDate: month(0), numberOfMonths: 12, billingPeriodMonths: 1, paymentFrequency: "MONTHLY", ...over });
/** The rent of each period of the term, the periods being `every` months long. */
const rents = (l: RentedLease, every = 1, term = 12, dayOfMonth = 1) =>
  Array.from({ length: Math.ceil(term / every) }, (_, i) => leaseRentForPeriod({ ...l, billingPeriodMonths: every }, month(i * every, dayOfMonth)).rent);
const total = (amounts: number[]) => Math.round(amounts.reduce((s, a) => s + a * 100, 0)) / 100;

describe("the rent of a lease after its discount", () => {
  it("takes a percentage off each period", () => {
    const l = lease({ discountType: "PERCENTAGE", discountAmount: 10 });
    expect(leaseRentForPeriod(l, month(0))).toEqual({ fullRent: 500, discount: 50, rent: 450 });
    expect(rents(l)).toEqual(Array(12).fill(450));
    expect(rents(l, 3)).toEqual([1350, 1350, 1350, 1350]);
    expect(leaseRentForPeriod(l, month(30)).rent, "a percentage has no last month").toBe(450);
    expect(leaseRentForPeriod(lease({ discountType: "PERCENTAGE", discountAmount: 100 }), month(0)).rent).toBe(0);
    expect(rents(lease({ rentAmount: 333.33, discountType: "PERCENTAGE", discountAmount: 10 })), "each period rounded on its own").toEqual(Array(12).fill(300));
  });

  /** Invoices the months `from` to `to` (0-based) one by one, as the automatic run does; `atFull` months without a discount. */
  const invoiceMonths = (l: RentedLease, from: number, to: number, history: Array<DiscountHistory[number]>, atFull = false) => {
    const charged: number[] = [];
    for (let i = from; i < to; i++) {
      const rent = atFull ? { rent: 500, discount: 0 } : leaseRentForPeriod(l, month(i), undefined, history);
      history.push({ periods: [{ periodStart: month(i), periodEnd: new Date(month(i + 1).getTime() - 86_400_000) }], discount: rent.discount });
      charged.push(rent.rent);
    }
    return charged;
  };

  it("keeps the shares it has been giving as the months are invoiced one by one", () => {
    const history: Array<DiscountHistory[number]> = [];
    expect(invoiceMonths(lease({ discountType: "FIXED", discountAmount: 100 }), 0, 13, history)).toEqual([...Array(11).fill(491.67), 491.63, 500]);
  });

  it("spreads a fixed discount added halfway over the months not yet invoiced", () => {
    const history: Array<DiscountHistory[number]> = [];
    const before = invoiceMonths(lease(), 0, 6, history, true);
    const after = invoiceMonths(lease({ discountType: "FIXED", discountAmount: 100 }), 6, 12, history);
    expect(after).toEqual([...Array(5).fill(483.34), 483.3]);
    expect(total([...before, ...after])).toBe(5900);
  });

  it("spreads what is left of a fixed discount over a term made longer", () => {
    const history: Array<DiscountHistory[number]> = [];
    const first = invoiceMonths(lease({ discountType: "FIXED", discountAmount: 100 }), 0, 6, history);
    expect(total(first)).toBe(2950.02); // 49.98 given
    const rest = invoiceMonths(lease({ numberOfMonths: 24, discountType: "FIXED", discountAmount: 100 }), 6, 24, history);
    expect(total([...first, ...rest])).toBe(11900);
    expect(rest.every((r) => r < 500 && r > 497)).toBe(true);
  });

  it("gives no more once the discount is used up, and never charges above the full rent", () => {
    const history: Array<DiscountHistory[number]> = [{ periods: [{ periodStart: month(0), periodEnd: day("2027-01-31") }], discount: 150 }];
    expect(leaseRentForPeriod(lease({ discountType: "FIXED", discountAmount: 100 }), month(1), undefined, history).rent).toBe(500);
    const lowered: Array<DiscountHistory[number]> = [];
    invoiceMonths(lease({ discountType: "FIXED", discountAmount: 100 }), 0, 6, lowered);
    const rest = invoiceMonths(lease({ discountType: "FIXED", discountAmount: 50 }), 6, 12, lowered);
    expect(total(rest), "the 2 cents left").toBe(2999.98);
    expect(Math.min(...rest)).toBeGreaterThanOrEqual(499.98);
  });

  it("counts as given the full rent less the rent a line charges, on lines billed under a fixed discount only", () => {
    const fixed = billedUnder({ discountType: "FIXED", discountAmount: 100 }, 1500);
    expect(fixed).toEqual({ fullRent: 1500, discountType: "FIXED", discountAmount: 100 });
    expect(discountGivenOn({ amount: 1475.01, ...fixed })).toBe(24.99);
    expect(discountGivenOn({ amount: 1200, ...fixed }), "a rent typed lower").toBe(300);
    expect(discountGivenOn({ amount: 1600, ...fixed }), "never below 0").toBe(0);
    expect(discountGivenOn({ amount: 1350, ...billedUnder({ discountType: "PERCENTAGE", discountAmount: 10 }, 1500) })).toBe(0);
    expect(discountGivenOn({ amount: 1400, ...billedUnder({}, 1500) })).toBe(0);
    expect(billedUnder({ discountType: "FIXED", discountAmount: 0 }, 500)).toEqual({ fullRent: 500, discountType: "NONE", discountAmount: 0 });
    expect(discountGivenOn({ amount: 400, discountType: "FIXED" }), "a line written without its full rent").toBe(0);
  });

  it("spreads a fixed amount over the months, the last one taking the rounding", () => {
    const l = lease({ discountType: "FIXED", discountAmount: 100 });
    expect(rents(l)).toEqual([...Array(11).fill(491.67), 491.63]);
    expect(total(rents(l))).toBe(5900);
    expect(rents(l, 3)).toEqual([1475.01, 1475.01, 1475.01, 1474.97]);
    expect(total(rents(l, 3))).toBe(5900);
    for (const after of [12, 13, 40]) expect(leaseRentForPeriod(l, month(after)).rent, `month ${after + 1}`).toBe(500);
  });

  it("takes the months from the number of months, else the length, else the dates", () => {
    const start = month(0);
    expect(leaseTermMonths({ startDate: start, numberOfMonths: 10, leasePeriodMonths: 12, endDate: day("2027-06-30") })).toBe(10);
    expect(leaseTermMonths({ startDate: start, leasePeriodMonths: 12, endDate: day("2027-06-30") })).toBe(12);
    for (const [end, months] of [["2027-12-31", 12], ["2028-01-01", 12], ["2027-12-30", 11], ["2027-02-15", 1], ["2027-01-20", null]] as const) {
      expect(leaseTermMonths({ startDate: start, endDate: day(end) }), end).toBe(months);
    }
    expect(leaseTermMonths({ startDate: day("2027-01-15"), endDate: day("2027-07-14") })).toBe(6);
    expect(leaseTermMonths({ startDate: start })).toBeNull();
    expect(leaseRentForPeriod(lease({ numberOfMonths: null, discountType: "FIXED", discountAmount: 100 }), start).rent).toBe(500);
  });

  it("reads a lease stored at the Company's midnight as the same day", () => {
    const l = lease({ startDate: new Date("2026-12-31T21:00:00.000Z"), discountType: "FIXED", discountAmount: 100 });
    expect(leaseRentForPeriod(l, month(0)).rent).toBe(491.67);
    expect(leaseRentForPeriod(l, new Date("2027-11-30T21:00:00.000Z")).rent).toBe(491.63);
    expect(leaseRentForPeriod(l, month(12)).rent).toBe(500);
  });

  it("counts only the lines of the lease's own term: an Invoice that names no Lease is read by the next lease of the tenant too", () => {
    // The second lease of the tenant on the Unit, July to December 2027, with 60 off. Its history also holds an Invoice
    // that names no Lease, for March 2027: the first lease's month, which gave that lease 50 off.
    const next = lease({ startDate: day("2027-07-01"), endDate: day("2027-12-31"), numberOfMonths: 6, discountType: "FIXED", discountAmount: 60 });
    const march = { periodStart: day("2027-03-01"), periodEnd: day("2027-03-31") };
    const july = { periodStart: day("2027-07-01"), periodEnd: day("2027-07-31") };
    const rentsOf = (history: DiscountHistory) => Array.from({ length: 6 }, (_, i) => leaseRentForPeriod(next, day(`2027-${String(7 + i).padStart(2, "0")}-01`), undefined, history).rent);
    expect(total(rentsOf([{ periods: [{ ...march, discount: 50 }], discount: 50 }])), "line by line").toBe(2940);
    expect(total(rentsOf([{ periods: [march], discount: 50 }])), "an Invoice's total only").toBe(2940);
    // One Invoice with March (the first lease's) and July (this one's) on it: only July's 10 is this lease's.
    const both = rentsOf([{ periods: [{ ...march, discount: 50 }, { ...july, discount: 10 }], discount: 60 }]).slice(1);
    expect(total(both), "the other five months share the 50 left").toBe(2450);
  });

  it("counts a part month at either end as its calendar month", () => {
    // A lease from the 15th, billed by the calendar: thirteen calendar months, the first twelve with a share.
    const l = lease({ startDate: month(0, 15), discountType: "FIXED", discountAmount: 100 });
    const billed = Array.from({ length: 13 }, (_, i) => leaseRentForPeriod(l, month(i)));
    expect(total(billed.map((b) => b.discount))).toBe(100);
    expect(billed[12].rent).toBe(500);
    const quarters = Array.from({ length: 5 }, (_, i) => leaseRentForPeriod({ ...l, startDate: month(1, 15), billingPeriodMonths: 3 }, month(i * 3)).discount);
    expect(total(quarters)).toBe(100);
    expect(quarters[0], "two of the first quarter's months are the lease's").toBe(16.66);
  });

  it("never charges less than nothing, and spends a discount larger than the rent on the rent alone", () => {
    const l = lease({ discountType: "FIXED", discountAmount: 7000 });
    expect(rents(l)).toEqual(Array(12).fill(0));
    expect(total(rents(lease({ rentAmount: 8.34, discountType: "FIXED", discountAmount: 100.04 })))).toBe(0.04);
  });

  it("shares a fixed discount between weeks by their days", () => {
    const l = lease({ paymentFrequency: "WEEKLY", billingPeriodMonths: null, discountType: "FIXED", discountAmount: 100 });
    // Weeks from the Monday before the lease starts until after its last month.
    const weeks = Array.from({ length: 55 }, (_, i) => leaseRentForPeriod(l, new Date(day("2026-12-28").getTime() + i * 7 * 86_400_000)));
    expect(total(weeks.map((w) => w.discount))).toBe(100);
    expect(Math.max(...weeks.map((w) => w.discount))).toBeLessThan(2.5);
    expect(leaseRentForPeriod({ ...l, discountType: "PERCENTAGE", discountAmount: 10 }, day("2027-01-04")).rent).toBe(450);
  });

  it("prices another length of period when one is asked for", () => {
    expect(leaseRentForPeriod(lease({ discountType: "PERCENTAGE", discountAmount: 10 }), month(0), 3)).toEqual({ fullRent: 1500, discount: 150, rent: 1350 });
  });

  it("gives a lease without a discount the rent it always had", () => {
    for (const rentAmount of [500, 333.33, 0.1, 1234.567, 0, -5, null, Number.NaN]) {
      for (const billingPeriodMonths of [1, 2, 3, 12, null]) {
        for (const paymentFrequency of ["MONTHLY", "QUARTERLY", "WEEKLY", "CUSTOM"]) {
          for (const discount of [{}, { discountType: "NONE" }, { discountType: null, discountAmount: null }, { discountType: "FIXED", discountAmount: 0 }, { discountType: "PERCENTAGE", discountAmount: 0 }]) {
            const l = { ...lease({ rentAmount, billingPeriodMonths, paymentFrequency }), ...discount };
            const rent = resolveLeasePeriodRent(l);
            expect(leaseRentForPeriod(l, month(3))).toEqual({ fullRent: rent, discount: 0, rent });
          }
        }
      }
    }
    expect(periodRentAmount(500, 3)).toBe(1500);
  });
});

describe("the invoices of the whole term and the lease form", () => {
  it("come to the same total, to the cent, whatever the rent, discount, months and billing period", () => {
    let tried = 0;
    for (const rentAmount of [500, 333.33, 33.33, 99.99, 1250.5, 7.77, 1]) {
      for (const months of [1, 5, 6, 12, 24, 36]) {
        for (const every of [1, 2, 3, 6, 12].filter((n) => months % n === 0)) {
          for (const [discountType, amounts] of [["PERCENTAGE", [0.5, 7, 10, 12.5, 33.33, 99, 100]], ["FIXED", [0.05, 1, 100, 99.99, 777.77, 50000]]] as const) {
            for (const discountAmount of amounts) {
              const l = lease({ rentAmount, numberOfMonths: months, discountType, discountAmount });
              const invoiced = rents(l, every, months);
              const form = { rentAmount, months, periodMonths: every, discountType, discountAmount };
              const what = `${rentAmount} x ${months}, every ${every}, ${discountType} ${discountAmount}: ${invoiced}`;
              expect(total(invoiced), what).toBe(leaseTermRent(form));
              for (const r of invoiced) expect(r >= 0 && r <= Math.round(rentAmount * every * 100) / 100, what).toBe(true);
              if (months > every && discountAmount >= 1 && discountAmount < 100 && rentAmount > 30) expect(invoiced[0], what).toBe(rentAfterDiscount(form, every));
              tried++;
            }
          }
        }
      }
    }
    expect(tried).toBeGreaterThan(1500);
  });
});

describe("the discount in an Invoice's notes", () => {
  const l = lease({ discountType: "PERCENTAGE", discountAmount: 10 });
  it("says the full rent, the discount and the rent charged", () => {
    expect(withRentDiscountNote("Bulk", l, [{ periodStart: month(0), amount: 450 }, { periodStart: month(1), amount: 450 }])).toBe("Bulk\nFull rent 1000.00, lease discount (10%) 100.00, rent charged 900.00.");
    expect(withRentDiscountNote(undefined, lease({ discountType: "FIXED", discountAmount: 100 }), [{ periodStart: month(0), amount: 491.67 }])).toBe("Full rent 500.00, lease discount 8.33, rent charged 491.67.");
    expect(withRentDiscountNote("", l, [{ periodStart: month(0), amount: 1350 }], 3)).toBe("Full rent 1500.00, lease discount (10%) 150.00, rent charged 1350.00.");
  });
  it("says nothing when another rent was charged, or there is no discount or no rent", () => {
    expect(withRentDiscountNote("By hand", l, [{ periodStart: month(0), amount: 400 }])).toBe("By hand");
    expect(withRentDiscountNote("Plain", lease(), [{ periodStart: month(0), amount: 500 }])).toBe("Plain");
    expect(withRentDiscountNote(undefined, l, [])).toBeUndefined();
  });
});
