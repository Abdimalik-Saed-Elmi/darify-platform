import { describe, expect, it } from "vitest";
import {
  customerRefreshFor,
  selectBillableTenant,
} from "./utility-customer-rules";

const t = (id: string, displayName = id) => ({
  id,
  displayName,
  contactPhone: "+252616666886",
});

describe("selectBillableTenant", () => {
  it("picks the Primary Tenant, whatever the order", () => {
    expect(
      selectBillableTenant([
        { role: "CO_TENANT", tenant: t("co") },
        { role: "PRIMARY", tenant: t("primary") },
      ])?.id,
    ).toBe("primary");
  });
  it("never bills a Guarantor", () => {
    expect(
      selectBillableTenant([{ role: "GUARANTOR", tenant: t("g") }]),
    ).toBeNull();
  });
  it("falls back to another occupying Tenant when no Primary is bound", () => {
    expect(
      selectBillableTenant([
        { role: "GUARANTOR", tenant: t("g") },
        { role: "OCCUPANT", tenant: t("occ") },
      ])?.id,
    ).toBe("occ");
  });
  it("returns null with no tenants", () => {
    expect(selectBillableTenant([])).toBeNull();
  });
});

describe("customerRefreshFor", () => {
  const unit = {
    unitNumber: "A-101",
    buildingId: "b1",
    buildingName: "Sky Tower",
  };

  it("repoints the customer to the new Tenant after a tenant change", () => {
    expect(
      customerRefreshFor(
        {
          tenantId: "old",
          customerName: "Old Tenant",
          houseNo: "A-101",
          buildingId: "b1",
          area: "Sky Tower",
          isActive: true,
        },
        { ...unit, tenant: t("new", "New Tenant") },
      ),
    ).toEqual({ tenantId: "new", customerName: "New Tenant" });
  });

  it("returns null when nothing changed", () => {
    expect(
      customerRefreshFor(
        {
          tenantId: "new",
          customerName: "New Tenant",
          houseNo: "A-101",
          buildingId: "b1",
          area: "Sky Tower",
          isActive: true,
        },
        { ...unit, tenant: t("new", "New Tenant") },
      ),
    ).toBeNull();
  });

  it("refreshes the unit details and reactivates the customer", () => {
    expect(
      customerRefreshFor(
        {
          tenantId: "x",
          customerName: "X",
          houseNo: "old-no",
          buildingId: "b0",
          area: "Old",
          isActive: false,
        },
        { ...unit, tenant: t("x", "X") },
      ),
    ).toEqual({
      houseNo: "A-101",
      buildingId: "b1",
      area: "Sky Tower",
      isActive: true,
    });
  });
});
