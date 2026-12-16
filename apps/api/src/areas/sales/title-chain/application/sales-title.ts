import type { SalesTitleUser, UploadedEvidenceFile } from "../domain/sales-title";

/**
 * THE APPLICATION SERVICES OF SALES' TITLE CHAIN AND INVENTORY ITEMS ON NESTJS (issue #194, P2-15): the six no-money
 * writes - a Unit into and out of sales inventory (Sales.Routes.ts), and on /sales/title a Unit's chain, its location,
 * an owner and a piece of evidence (Title.Routes.ts) - and the five reads on the same routers. The listings and the two
 * title holds (the double-sale check and its resolution) decide money and stay on Express until Phase 3.
 *
 * The rules are sales' services', reached through one port the module binds to its infrastructure. Each store method
 * is exactly what its Express handler did between its body parse and its answer.
 */
export interface SalesTitleStore {
  /** GET .../title/rules: the weights and thresholds in force. */
  rules(): Record<string, unknown>;
  /** A chain's view with its completeness, by chain or by Unit; null when there is none. */
  chainView(companyId: string, where: { titleChainId?: string; unitId?: string }): Promise<Record<string, unknown> | null>;
  /** The completeness of no chain at all (the body of the Unit read's 404). */
  noChainCompleteness(): unknown;
  /** GET .../chains/:chainId/completeness: the score, every check and what is missing; null when there is no chain. */
  completeness(companyId: string, titleChainId: string): Promise<Record<string, unknown> | null>;
  /** createTitleChain in one transaction; the chain's id. */
  createChain(input: { companyId: string; unitId: string; chain: Record<string, unknown>; user: SalesTitleUser }): Promise<string>;
  /** updateTitleChainLocation in one transaction. */
  updateChain(input: { companyId: string; titleChainId: string; chain: Record<string, unknown>; user: SalesTitleUser }): Promise<void>;
  /** The Company's own Person recorded first when the owner is "the Company", then addTitleLink in one transaction. */
  addLink(input: { companyId: string; titleChainId: string; link: Record<string, unknown>; user: SalesTitleUser }): Promise<unknown>;
  /** The private document check or the upload, then the Document and addTitleEvidence in one transaction. */
  addEvidence(input: { companyId: string; titleChainId: string; evidence: Record<string, unknown>; file: UploadedEvidenceFile | null; user: SalesTitleUser }): Promise<unknown>;
  /** Every inventory period of the Unit, closed ones included. */
  listInventory(companyId: string, unitId: string): Promise<unknown[]>;
  /** attachInventoryItem in one transaction, then its audit row. */
  attachInventory(input: { companyId: string; unitId: string; effectiveFrom: Date; user: SalesTitleUser }): Promise<unknown>;
  /** detachInventoryItem in one transaction, then its audit row. */
  detachInventory(input: { companyId: string; unitId: string; effectiveTo: Date; user: SalesTitleUser }): Promise<unknown>;
}

export const SALES_TITLE_STORE = Symbol("SALES_TITLE_STORE");
export const SALES_TITLE = Symbol("SALES_TITLE");

/** The one service the controller is given: each method is one route's work, through the store. */
export class SalesTitle {
  constructor(private readonly store: SalesTitleStore) {}

  rules(): Record<string, unknown> {
    return this.store.rules();
  }

  chainOfUnit(companyId: string, unitId: string) {
    return this.store.chainView(companyId, { unitId });
  }

  chain(companyId: string, titleChainId: string) {
    return this.store.chainView(companyId, { titleChainId });
  }

  noChainCompleteness(): unknown {
    return this.store.noChainCompleteness();
  }

  completeness(companyId: string, titleChainId: string) {
    return this.store.completeness(companyId, titleChainId);
  }

  /** POST .../units/:unitId/chain: the chain written, then read back as its view. */
  async createChain(input: { companyId: string; unitId: string; chain: Record<string, unknown>; user: SalesTitleUser }) {
    const id = await this.store.createChain(input);
    return this.store.chainView(input.companyId, { titleChainId: id });
  }

  /** PATCH .../chains/:chainId: the change written, then the chain read back as its view. */
  async updateChain(input: { companyId: string; titleChainId: string; chain: Record<string, unknown>; user: SalesTitleUser }) {
    await this.store.updateChain(input);
    return this.store.chainView(input.companyId, { titleChainId: input.titleChainId });
  }

  addLink(input: { companyId: string; titleChainId: string; link: Record<string, unknown>; user: SalesTitleUser }) {
    return this.store.addLink(input);
  }

  addEvidence(input: { companyId: string; titleChainId: string; evidence: Record<string, unknown>; file: UploadedEvidenceFile | null; user: SalesTitleUser }) {
    return this.store.addEvidence(input);
  }

  listInventory(companyId: string, unitId: string) {
    return this.store.listInventory(companyId, unitId);
  }

  attachInventory(input: { companyId: string; unitId: string; effectiveFrom: Date; user: SalesTitleUser }) {
    return this.store.attachInventory(input);
  }

  detachInventory(input: { companyId: string; unitId: string; effectiveTo: Date; user: SalesTitleUser }) {
    return this.store.detachInventory(input);
  }
}
