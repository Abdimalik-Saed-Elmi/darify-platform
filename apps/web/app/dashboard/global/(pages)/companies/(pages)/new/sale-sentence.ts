/**
 * WHAT A NEW COMPANY WILL PAY, IN WORDS - its own module so it can be tested.
 *
 * The owner, PLATFORM.md section 5: the Review step shows "in one paragraph in plain language, what
 * this company will pay and what they will get - because that is the sentence that will be repeated
 * to the client, and it should come from the system rather than from memory."
 *
 * A sentence read out to a client is a promise, so it has cases of its own.
 */
/** What GET /api/v1/global/plans/for-sale returns, of what the wizard needs. */
export type PlanRow = {
    id: string;
    name: string;
    monthlyPrice: number;
    setupPrice: number;
    /** What one building over the allowance costs per month (item 2): buildings are the only thing counted. */
    pricePerExtraBuilding: number;
    maxBuildings: number;
    maxStaffUsers: number;
    isActive: boolean;
    retired?: boolean;
};

/**
 * AN OVERRIDE AT THE POINT OF SALE (the owner, PLATFORM.md section 5). What is agreed in the room
 * while the company is being created: a discount, extra buildings, or a trial end date - "each with
 * a reason, written down".
 *
 * It is granted after the company exists, through item 3's own route, so there is one way an
 * override is ever created and one place its rules live.
 */
export type SaleOverride = {
    kind: "" | "discount_amount" | "discount_percent" | "extra_buildings";
    amount: string;
    percent: string;
    buildings: string;
    reason: string;
};

/**
 * THE SENTENCE A CLIENT IS TOLD (the owner, PLATFORM.md section 5): "in one paragraph in plain
 * language, what this company will pay and what they will get - because that is the sentence that
 * will be repeated to the client, and it should come from the system rather than from memory."
 *
 * It is built from the plan the step chose and the override agreed beside it - the same inputs the
 * API will use when it works the bill out - so the words here and the figure there agree.
 */
export function saleSentence(plan: PlanRow | undefined, sale: SaleOverride, trialEndsOn: string): string {
    if (!plan) {
        return "No plan is being assigned, so nothing will be charged yet. A plan can be assigned from Billing afterwards.";
    }
    const parts: string[] = [];
    const extraBuildings = sale.kind === "extra_buildings" ? Number(sale.buildings || 0) : 0;
    const buildingsIncluded = plan.maxBuildings < 0 ? -1 : plan.maxBuildings + extraBuildings;

    const monthly = plan.monthlyPrice;
    const pct = sale.kind === "discount_percent" ? Number(sale.percent || 0) : 0;
    const off = sale.kind === "discount_amount" ? Number(sale.amount || 0) : 0;
    const after = Math.max(0, Math.round((monthly * (1 - Math.min(pct, 100) / 100) - off) * 100) / 100);

    parts.push(`${plan.name}: ${after} a month`);
    if (pct) parts.push(`after ${pct}% off the ${monthly} list price`);
    if (off) parts.push(`after ${off} off the ${monthly} list price`);
    if (plan.setupPrice) parts.push(`plus ${plan.setupPrice} once, to set up`);
    parts.push(buildingsIncluded < 0 ? "with unlimited buildings" : `with ${buildingsIncluded} building${buildingsIncluded === 1 ? "" : "s"} included`);
    if (extraBuildings) parts.push(`(${plan.maxBuildings} on the plan and ${extraBuildings} agreed)`);
    if (plan.pricePerExtraBuilding && buildingsIncluded >= 0) parts.push(`then ${plan.pricePerExtraBuilding} a month for each building after that`);
    parts.push(plan.maxStaffUsers < 0 ? "and unlimited staff logins" : `and ${plan.maxStaffUsers} staff logins`);
    const sentence = parts.join(", ").replace(/, (and|with|then|after|plus|\()/g, " $1");
    const trial = trialEndsOn ? ` The trial ends on ${trialEndsOn}; nothing is switched off on that date - a person decides.` : "";
    const why = sale.reason.trim() ? ` Agreed because: ${sale.reason.trim()}.` : "";
    return `${sentence}.${trial}${why}`;
}

