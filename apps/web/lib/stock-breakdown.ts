export type PackBreakdown = {
  fullPacks: number
  remainderBase: number
  packFactor: number
  packLabel: string
  decimalPacks: number
  summaryLine: string
  decimalLine: string
}

/**
 * Pick largest non-base packaging factor for sack-style display (e.g. 475 kg → 9×50kg + 25kg).
 */
export function pickDisplayPackUnit(
  productUnits: Array<{ factor: number; isBase: boolean; unit?: { name?: string; symbol?: string } }>
): { factor: number; label: string } | null {
  const nonBase = productUnits.filter((u) => !u.isBase && u.factor > 0)
  if (nonBase.length === 0) return null
  const best = [...nonBase].sort((a, b) => b.factor - a.factor)[0]
  const label = best.unit?.name || best.unit?.symbol || "pack"
  return { factor: best.factor, label }
}

export function formatStockBreakdown(
  totalBase: number,
  productUnits: Array<{ factor: number; isBase: boolean; unit?: { name?: string; symbol?: string } }>,
  baseLabel = "kg"
): PackBreakdown | null {
  const pack = pickDisplayPackUnit(productUnits)
  if (!pack || pack.factor <= 0 || !Number.isFinite(totalBase)) return null

  const fullPacks = Math.floor(totalBase / pack.factor)
  const remainderBase = totalBase - fullPacks * pack.factor
  const decimalPacks = totalBase / pack.factor

  const summaryLine =
    remainderBase > 0.0001
      ? `${fullPacks} × ${pack.label} (${pack.factor} ${baseLabel}) + ${remainderBase.toLocaleString(undefined, { maximumFractionDigits: 3 })} ${baseLabel}`
      : `${fullPacks} × ${pack.label} (${pack.factor} ${baseLabel})`

  const decimalLine = `${decimalPacks.toLocaleString(undefined, { maximumFractionDigits: 2 })} × ${pack.label} (${pack.factor} ${baseLabel})`

  return {
    fullPacks,
    remainderBase,
    packFactor: pack.factor,
    packLabel: pack.label,
    decimalPacks,
    summaryLine,
    decimalLine,
  }
}
