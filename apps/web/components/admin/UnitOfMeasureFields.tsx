'use client'

import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api-client'
import { formatApiError } from '@/lib/format-api-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchableSelect } from '@/components/ui/searchable-select'

export interface UnitOfMeasureRow {
  id: string
  name: string
  isActive: boolean
}

export const UNITS_OF_MEASURE_QUERY_KEY = ['units-of-measure'] as const

/** The Company's Units of Measure (active and deactivated). */
export function useUnitsOfMeasure() {
  return useQuery({
    queryKey: [...UNITS_OF_MEASURE_QUERY_KEY, 'all'],
    queryFn: async () => {
      const res = await apiFetch<UnitOfMeasureRow[]>(
        '/api/v1/admin/units-of-measure?includeInactive=true',
      )
      if (!res.success) throw new Error(formatApiError(res.error) || 'Failed to load Units of Measure')
      return res.data ?? []
    },
    staleTime: 60_000,
  })
}

export interface ItemUnitsValue {
  baseUnitId: string
  buyingUnitId: string
  buyingUnitSize: string
}

export function itemUnitsBody(value: ItemUnitsValue) {
  if (!value.baseUnitId) throw new Error('Base unit is required')
  if (!value.buyingUnitId) {
    return { baseUnitId: value.baseUnitId, buyingUnitId: null, buyingUnitSize: null }
  }
  const size = parseFloat(value.buyingUnitSize)
  if (Number.isNaN(size) || size <= 0) {
    throw new Error('Enter how many base units are in one buying unit')
  }
  return { baseUnitId: value.baseUnitId, buyingUnitId: value.buyingUnitId, buyingUnitSize: size }
}

const NO_BUYING_UNIT = '__none__'

/**
 * Base unit (what stock and use are counted in) and an optional buying unit
 * that holds a fixed number of base units (a box of 12 pieces).
 */
export function UnitOfMeasureFields({
  value,
  onChange,
  idPrefix,
  baseUnitLocked,
}: {
  value: ItemUnitsValue
  onChange: (next: ItemUnitsValue) => void
  idPrefix: string
  /** Stock already counted in the base unit: it can no longer change. */
  baseUnitLocked?: boolean
}) {
  const { data: units = [], isLoading } = useUnitsOfMeasure()
  // Deactivated units can stay on an item that has them, but are not offered otherwise.
  const offered = (currentId: string) =>
    units.filter((u) => u.isActive || u.id === currentId)
  const baseName = units.find((u) => u.id === value.baseUnitId)?.name
  const buyingName = units.find((u) => u.id === value.buyingUnitId)?.name

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-base-unit`} required>
          Base unit
        </Label>
        <SearchableSelect
          id={`${idPrefix}-base-unit`}
          value={value.baseUnitId}
          onValueChange={(baseUnitId) =>
            onChange({
              ...value,
              baseUnitId,
              buyingUnitId: value.buyingUnitId === baseUnitId ? '' : value.buyingUnitId,
            })
          }
          options={offered(value.baseUnitId).map((u) => ({ value: u.id, label: u.name }))}
          placeholder={isLoading ? 'Loading…' : 'Select unit'}
          searchPlaceholder="Search units…"
          emptyText="No units — admins add them in Settings."
          disabled={isLoading || baseUnitLocked}
        />
        <p className="text-xs text-slate-500">
          {baseUnitLocked
            ? 'Stock is already counted in this unit, so it cannot change.'
            : 'Stock and use are always counted in this unit.'}
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-buying-unit`}>Buying unit (optional)</Label>
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <SearchableSelect
              id={`${idPrefix}-buying-unit`}
              value={value.buyingUnitId || NO_BUYING_UNIT}
              onValueChange={(v) =>
                onChange({ ...value, buyingUnitId: v === NO_BUYING_UNIT ? '' : v })
              }
              options={[
                { value: NO_BUYING_UNIT, label: 'None' },
                ...offered(value.buyingUnitId)
                  .filter((u) => u.id !== value.baseUnitId)
                  .map((u) => ({ value: u.id, label: u.name })),
              ]}
              placeholder="None"
              searchPlaceholder="Search units…"
              disabled={isLoading || !value.baseUnitId}
            />
          </div>
          {value.buyingUnitId ? (
            <Input
              id={`${idPrefix}-buying-size`}
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={value.buyingUnitSize}
              onChange={(e) => onChange({ ...value, buyingUnitSize: e.target.value })}
              placeholder="Size"
              aria-label="Base units in one buying unit"
              className="w-28 rounded-xl font-mono tabular-nums"
            />
          ) : null}
        </div>
        <p className="text-xs text-slate-500">
          {value.buyingUnitId && baseName && buyingName
            ? `1 ${buyingName} = ${value.buyingUnitSize || '?'} ${baseName}`
            : 'e.g. a box that holds 12 pieces.'}
        </p>
      </div>
    </>
  )
}
