import type { LocationInfo } from '../auth'

/**
 * Multi-location aggregation helpers.
 *
 * Each function receives an array of per-location results and combines them
 * into a single response with:
 *   - `mode: 'aggregate'`
 *   - `locations_queried` — which venues were included
 *   - `combined`          — summed/merged totals across all locations
 *   - `by_location`       — original per-location data for drill-down
 *
 * The underlying tool functions (getDashboardSummary, getInventoryDelta,
 * getReorderAdvisory) are untouched — they always work on a single locationId.
 */

// ── Shared types ──────────────────────────────────────────────────────────────

export interface LocationResult<T> {
  locationId: number
  locationName: string
  data: T
}

/** Sum all numeric leaf values across an array of objects with the same shape. */
function sumNumericFields<T extends Record<string, any>>(items: T[]): Record<string, any> {
  if (items.length === 0) return {}
  const result: Record<string, any> = {}
  for (const key of Object.keys(items[0])) {
    const val = items[0][key]
    if (typeof val === 'number') {
      result[key] = items.reduce((acc, item) => acc + (item[key] ?? 0), 0)
    } else if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      result[key] = sumNumericFields(items.map((item) => item[key] ?? {}))
    } else {
      result[key] = val // keep the first item's value for non-numeric fields
    }
  }
  return result
}

// ── Dashboard ─────────────────────────────────────────────────────────────────

/**
 * Combines multiple per-location getDashboardSummary results.
 *
 * - summary:          numeric fields summed across all locations
 * - alerts:           counts summed; product/tag arrays merged and tagged with locationName
 * - stockLevels:      concatenated, each item tagged with locationId/locationName
 * - storerooms:       concatenated, each item tagged with locationId/locationName
 * - zoneDistribution: concatenated, each item tagged with locationId/locationName
 * - velocity:         numeric fields summed
 * - topMovers:        merged and re-sorted by eventCount descending, top 20
 */
export function combineDashboards(results: LocationResult<any>[]) {
  const combined = {
    summary: sumNumericFields(results.map((r) => r.data.summary ?? {})),

    alerts: {
      ...sumNumericFields(
        results.map((r) => {
          const a = r.data.alerts ?? {}
          return {
            empty: a.empty ?? 0,
            lowStock: a.lowStock ?? 0,
            good: a.good ?? 0,
            overstock: a.overstock ?? 0,
            reconVariance: a.reconVariance ?? 0,
            staleInTransit: a.staleInTransit ?? 0,
          }
        })
      ),
      emptyProducts: results.flatMap((r) =>
        (r.data.alerts?.emptyProducts ?? []).map((p: any) => ({
          ...p,
          locationId: r.locationId,
          locationName: r.locationName,
        }))
      ),
      lowStockProducts: results.flatMap((r) =>
        (r.data.alerts?.lowStockProducts ?? []).map((p: any) => ({
          ...p,
          locationId: r.locationId,
          locationName: r.locationName,
        }))
      ),
      overstockProducts: results.flatMap((r) =>
        (r.data.alerts?.overstockProducts ?? []).map((p: any) => ({
          ...p,
          locationId: r.locationId,
          locationName: r.locationName,
        }))
      ),
      reconVarianceProducts: results.flatMap((r) =>
        (r.data.alerts?.reconVarianceProducts ?? []).map((p: any) => ({
          ...p,
          locationId: r.locationId,
          locationName: r.locationName,
        }))
      ),
      offlineTags: results.flatMap((r) =>
        (r.data.alerts?.offlineTags ?? []).map((t: any) => ({
          ...t,
          locationId: r.locationId,
          locationName: r.locationName,
        }))
      ),
    },

    stockLevels: results.flatMap((r) =>
      (r.data.stockLevels ?? []).map((s: any) => ({
        ...s,
        locationId: r.locationId,
        locationName: r.locationName,
      }))
    ),

    storerooms: results.flatMap((r) =>
      (r.data.storerooms ?? []).map((s: any) => ({
        ...s,
        locationId: r.locationId,
        locationName: r.locationName,
      }))
    ),

    zoneDistribution: results.flatMap((r) =>
      (r.data.zoneDistribution ?? []).map((z: any) => ({
        ...z,
        locationId: r.locationId,
        locationName: r.locationName,
      }))
    ),

    velocity: sumNumericFields(results.map((r) => r.data.velocity ?? {})),

    topMovers: {
      deployed: results
        .flatMap((r) =>
          (r.data.topMovers?.deployed ?? []).map((m: any) => ({
            ...m,
            locationId: r.locationId,
            locationName: r.locationName,
          }))
        )
        .sort((a: any, b: any) => (b.eventCount ?? 0) - (a.eventCount ?? 0))
        .slice(0, 20),
      restocked: results
        .flatMap((r) =>
          (r.data.topMovers?.restocked ?? []).map((m: any) => ({
            ...m,
            locationId: r.locationId,
            locationName: r.locationName,
          }))
        )
        .sort((a: any, b: any) => (b.eventCount ?? 0) - (a.eventCount ?? 0))
        .slice(0, 20),
    },
  }

  return {
    mode: 'aggregate' as const,
    locations_queried: results.map((r) => ({ id: r.locationId, name: r.locationName })),
    combined,
    by_location: results,
  }
}

// ── Inventory Delta ───────────────────────────────────────────────────────────

/**
 * Combines multiple per-location getInventoryDelta results.
 *
 * - window:   preserved from the first result (all share the same time window)
 * - summary:  event counts summed across all locations
 * - grouped:  arrays merged, each item tagged with locationId/locationName
 */
export function combineDeltas(results: LocationResult<any>[]) {
  const first = results[0]?.data ?? {}

  const combinedSummary = {
    totalEvents: results.reduce((acc, r) => acc + (r.data.summary?.totalEvents ?? 0), 0),
    byEventType: sumNumericFields(
      results.map((r) => r.data.summary?.byEventType ?? {})
    ),
  }

  // grouped is an array regardless of group_by mode — tag each item
  const combinedGrouped = results.flatMap((r) =>
    (r.data.grouped ?? []).map((item: any) => ({
      ...item,
      locationId: r.locationId,
      locationName: r.locationName,
    }))
  )

  return {
    mode: 'aggregate' as const,
    locations_queried: results.map((r) => ({ id: r.locationId, name: r.locationName })),
    combined: {
      window: first.window,
      summary: combinedSummary,
      grouped: combinedGrouped,
    },
    by_location: results,
  }
}

// ── Reorder Advisory ──────────────────────────────────────────────────────────

const URGENCY_ORDER: Record<string, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
  OK: 4,
}

/**
 * Combines multiple per-location getReorderAdvisory results.
 *
 * - summary:    counts and costs summed across all locations
 * - advisories: merged, each item tagged with locationId/locationName, re-sorted by urgency
 */
export function combineAdvisories(results: LocationResult<any>[]) {
  const combinedSummary = {
    totalProducts: results.reduce((acc, r) => acc + (r.data.summary?.totalProducts ?? 0), 0),
    actionRequired: results.reduce((acc, r) => acc + (r.data.summary?.actionRequired ?? 0), 0),
    criticalCount: results.reduce((acc, r) => acc + (r.data.summary?.criticalCount ?? 0), 0),
    highCount: results.reduce((acc, r) => acc + (r.data.summary?.highCount ?? 0), 0),
    mediumCount: results.reduce((acc, r) => acc + (r.data.summary?.mediumCount ?? 0), 0),
    lowCount: results.reduce((acc, r) => acc + (r.data.summary?.lowCount ?? 0), 0),
    okCount: results.reduce((acc, r) => acc + (r.data.summary?.okCount ?? 0), 0),
    estimatedReorderCost: Math.round(
      results.reduce((acc, r) => acc + (r.data.summary?.estimatedReorderCost ?? 0), 0) * 100
    ) / 100,
    productsWithNoSupplier: results.reduce(
      (acc, r) => acc + (r.data.summary?.productsWithNoSupplier ?? 0),
      0
    ),
  }

  const combinedAdvisories = results
    .flatMap((r) =>
      (r.data.advisories ?? []).map((item: any) => ({
        ...item,
        locationId: r.locationId,
        locationName: r.locationName,
      }))
    )
    .sort((a: any, b: any) => {
      const tierDiff = (URGENCY_ORDER[a.urgency] ?? 99) - (URGENCY_ORDER[b.urgency] ?? 99)
      if (tierDiff !== 0) return tierDiff
      return (a.daysOfStockRemaining ?? Infinity) - (b.daysOfStockRemaining ?? Infinity)
    })

  return {
    mode: 'aggregate' as const,
    locations_queried: results.map((r) => ({ id: r.locationId, name: r.locationName })),
    combined: {
      generatedAt: new Date().toISOString(),
      velocityWindowDays: results[0]?.data?.velocityWindowDays,
      summary: combinedSummary,
      advisories: combinedAdvisories,
    },
    by_location: results,
  }
}

// ── Resolution helper ─────────────────────────────────────────────────────────

/**
 * Resolves which locations a tool call should run against.
 *
 * - location_ids provided → validate each is accessible, use that subset
 * - location_ids omitted, 1 location → single mode
 * - location_ids omitted, 2+ locations → all locations (aggregate)
 */
export type LocationResolution =
  | { mode: 'single'; locationId: number }
  | { mode: 'multi'; locations: LocationInfo[] }
  | { mode: 'error'; reason: string }

export function resolveLocations(
  auth: { locationId: number; locationIds: number[]; locations: LocationInfo[] },
  requestedIds?: number[]
): LocationResolution {
  // Specific locations requested — validate access for each
  if (requestedIds && requestedIds.length > 0) {
    const inaccessible = requestedIds.filter((id) => !auth.locationIds.includes(id))
    if (inaccessible.length > 0) {
      const available = auth.locations.map((l) => `${l.name} (id: ${l.id})`).join(', ')
      return {
        mode: 'error',
        reason: `Location(s) ${inaccessible.join(', ')} are not accessible to your account. Available: ${available}`,
      }
    }
    if (requestedIds.length === 1) {
      return { mode: 'single', locationId: requestedIds[0] }
    }
    return {
      mode: 'multi',
      locations: auth.locations.filter((l) => requestedIds.includes(l.id)),
    }
  }

  // No specific request — auto-detect based on how many locations user has
  if (auth.locationIds.length <= 1) {
    return { mode: 'single', locationId: auth.locationId }
  }
  return { mode: 'multi', locations: auth.locations }
}
