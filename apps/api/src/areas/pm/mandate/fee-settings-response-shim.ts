/**
 * ADR-018 compatibility shim (Phase 0 step 8). The fee-settings endpoints return the UnitFeeSettings
 * row as it was before the row belonged to a Management Mandate. The Mandate link is structure, not
 * a change to the fee terms, so it is removed here and nowhere else. Step 13 (or the first frontend
 * change that wants the Mandate) drops the shim and the field appears.
 */
export function feeSettingsResponseShim<T extends { mandateId?: string | null }>(row: T): Omit<T, "mandateId"> {
  const { mandateId: _mandateId, ...frozen } = row;
  return frozen;
}
