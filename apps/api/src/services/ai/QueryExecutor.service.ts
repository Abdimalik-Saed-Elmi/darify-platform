import type { AIQueryPlan } from "@/validation/admin/chat/ChatValidation";

type DateRange = { gte: Date; lt: Date };

const startOfDay = (date: Date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
};

const addDays = (date: Date, days: number) => {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
};

const getDateRange = (plan: AIQueryPlan): DateRange => {
  const now = new Date();
  const todayStart = startOfDay(now);

  switch (plan.timeRange.type) {
    case "today":
      return { gte: todayStart, lt: addDays(todayStart, 1) };
    case "yesterday":
      return { gte: addDays(todayStart, -1), lt: todayStart };
    case "this_week": {
      const d = startOfDay(now);
      const day = d.getDay();
      const mondayShift = day === 0 ? -6 : 1 - day;
      const weekStart = addDays(d, mondayShift);
      return { gte: weekStart, lt: addDays(weekStart, 7) };
    }
    case "last_week": {
      const d = startOfDay(now);
      const day = d.getDay();
      const mondayShift = day === 0 ? -6 : 1 - day;
      const thisWeekStart = addDays(d, mondayShift);
      const lastWeekStart = addDays(thisWeekStart, -7);
      return { gte: lastWeekStart, lt: thisWeekStart };
    }
    case "this_month": {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      return { gte: start, lt: next };
    }
    case "last_month": {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const next = new Date(now.getFullYear(), now.getMonth(), 1);
      return { gte: start, lt: next };
    }
    case "custom": {
      const from = new Date(plan.timeRange.from as string);
      const to = new Date(plan.timeRange.to as string);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
        throw new Error("Invalid custom date range");
      }
      const maxSpanMs = 1000 * 60 * 60 * 24 * 92;
      if (to.getTime() - from.getTime() > maxSpanMs) {
        throw new Error("Custom date range exceeds maximum 92 days");
      }
      return { gte: from, lt: to };
    }
    default:
      return { gte: todayStart, lt: addDays(todayStart, 1) };
  }
};

const SCHEMA_NOTICE =
  "Sales, inventory, and payment aggregates are not wired to the current database schema yet (property-management migration). Results are empty placeholders.";

/**
 * Executes an AI query plan against live data.
 * Until POS/inventory models exist again, returns empty shapes so admin chat stays usable.
 */
export const executeQueryPlan = async (input: { companyId: string; plan: AIQueryPlan }) => {
  const { plan } = input;
  const range = getDateRange(plan);
  const period = { from: range.gte.toISOString(), to: range.lt.toISOString() };

  switch (plan.intent) {
    case "sales_summary":
      return {
        period,
        notice: SCHEMA_NOTICE,
        salesCount: 0,
        totalSales: 0,
        totalPaid: 0,
        totalChange: 0,
        averageOrderValue: 0,
      };

    case "top_products":
      return {
        period,
        notice: SCHEMA_NOTICE,
        count: 0,
        items: [] as { name: string; sku: string; quantity: number; revenue: number }[],
      };

    case "top_property_owners":
      return {
        period,
        notice: SCHEMA_NOTICE,
        count: 0,
        owners: [] as {
          name: string;
          email: string;
          phone: string;
          unitsOwned: number;
        }[],
      };

    case "inventory_alerts":
      return {
        notice: SCHEMA_NOTICE,
        count: 0,
        alerts: [] as {
          name: string;
          sku: string;
          quantity: number;
          reorderLevel: number;
          location: string;
        }[],
      };

    case "recent_transactions":
      return {
        period,
        notice: SCHEMA_NOTICE,
        count: 0,
        transactions: [] as {
          id: string;
          orderId: string;
          amount: number;
          status: string;
          party: string;
          timestamp: string;
        }[],
      };

    case "revenue_breakdown":
      return {
        period,
        notice: SCHEMA_NOTICE,
        total: 0,
        items: [] as { method: string; amount: number; count: number; percentage: number }[],
      };

    default:
      throw new Error("Unsupported intent");
  }
};
