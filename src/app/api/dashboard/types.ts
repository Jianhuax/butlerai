/**
 * Shared dashboard types used by helpers.ts and the MCP dashboard tool.
 * Extracted from parlevel-app's DashboardApi.ts (type-only — no runtime deps).
 */

export type StatusBreakdown = {
  available: number
  deployed: number
  inTransit: number
  damaged: number
  retired: number
  lost: number
  sold: number
  offline: number
}

/** Lightweight alert product summary used in alert lists. */
export type AlertItem = {
  productId: number
  productName: string
  totalUnits: number
  available: number
  deployed: number
}

export type StockLevelItem = {
  productId: number
  product: string
  stock: number
  totalStock: number
  totalValue: number
  status: 'Empty' | 'Low Stock' | 'Good'
  statusBreakdown: StatusBreakdown
  sku: string | null
  barcode: string | null
}

export type ZoneData = {
  id: number
  name: string
  value: number
  uniqueProducts: number
  readerSerial: string | null
}

export type TempStatus = 'ok' | 'high' | 'low' | 'no-sensor'

export type StoreroomStats = {
  id: number
  name: string
  location: string
  totalItems: number
  totalValue: number
  statusBreakdown: StatusBreakdown
  readerSerial: string | null
  requiresTemperatureTag: boolean
  temperatureTagId: string | null
  tempCelsius: number | null
  tempStatus: TempStatus
  tempRecordedAt: string | null
}

export type HourlyBucket = {
  hour: string
  today: number
  yesterday: number
}

export type TopMover = {
  productId: number
  productName: string
  imageUrl: string | null
  count: number
  locations: string[]
}

export type OfflineTagAlert = {
  productId: number | null
  productName: string
  tagEpc: string | null
  tagStatus: string
  lastEventTime: string | null
  currentLocation: string | null
  timeElapsed: string | null
}

export type DashboardSummary = {
  summary: {
    totalStorerooms: number
    totalZones: number
    totalProducts: number
    totalItems: number
    totalValue: number
    totalCost: number
    availableUnits: number
    deployedUnits: number
    inTransitUnits: number
    rfidHealthPct: number
    offlineTagCount: number
    staleInTransitCount: number
  }
  alerts: {
    empty: number
    lowStock: number
    good: number
    overstock: number
    reconVariance: number
    emptyProducts: AlertItem[]
    lowStockProducts: AlertItem[]
    overstockProducts: AlertItem[]
    reconVarianceProducts: AlertItem[]
    staleInTransit: number
    offlineTags: OfflineTagAlert[]
  }
  stockLevels: StockLevelItem[]
  storerooms: StoreroomStats[]
  zoneDistribution: ZoneData[]
  velocity: HourlyBucket[]
  topMovers: {
    deployed: TopMover[]
    restocked: TopMover[]
  }
}
