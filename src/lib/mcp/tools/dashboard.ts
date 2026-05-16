import type { SupabaseClient } from '@supabase/supabase-js'
import {
  normalizeProductEvents,
  flattenStockRows,
  deriveOfflineTags,
  buildOfflineStockMap,
  buildProductMap,
  buildStockAnalysis,
  buildStoreroomStats,
  buildZoneDistribution,
  buildVelocityAndMovers,
  buildSummaryTotals,
  toOfflineTagAlert,
} from '@/app/api/dashboard/helpers'
import {
  EVENTS_WINDOW_HOURS,
  ALERT_PRODUCTS_LIMIT,
} from '@/app/api/dashboard/constants'

export async function getDashboardSummary(
  supabase: SupabaseClient,
  locationId: number,
) {
  const eventsSince = new Date(Date.now() - EVENTS_WINDOW_HOURS * 60 * 60 * 1000).toISOString()

  const [
    hotelProductsResult,
    storeroomsResult,
    zonesResult,
    offlineTagsResult,
    readerAssignmentsResult,
    tempReadingsResult,
    productEventsResult,
  ] = await Promise.all([
    supabase
      .from('products')
      .select(`
        id, sku, barcode, selling_price, cost_price,
        products_catalog ( name, per_case, size, image_url, unit_id, units ( name, symbol ) ),
        products_tag (
          id, tag_epc,
          product_inventory_stock ( id, storeroom_id, zone_id, status, updated_at )
        )
      `)
      .eq('location_id', locationId)
      .eq('status', 1),

    supabase
      .from('storerooms')
      .select('id, name, location, reader_serial, temperature_tag_id, requires_temperature_tag')
      .eq('location_id', locationId)
      .eq('status', 1),

    supabase
      .from('zones')
      .select('id, name, reader_serial')
      .eq('location_id', locationId)
      .eq('status', 1),

    supabase
      .from('products_tag')
      .select(`
        id, tag_epc,
        products!inner ( id, location_id, products_catalog ( name, image_url ) ),
        product_inventory_stock ( id, status, updated_at )
      `)
      .eq('products.location_id', locationId),

    supabase
      .from('storeroom_outlet_antenna_reader')
      .select('storeroom_id, antenna_reader ( id, model, serial_no )')
      .not('storeroom_id', 'is', null),

    supabase
      .from('temperature_readings')
      .select('storeroom_id, temperature_celsius, recorded_at')
      .eq('location_id', locationId)
      .order('recorded_at', { ascending: false })
      .limit(500),

    supabase
      .from('rfid_events')
      .select(`
        id, event_type_id, area_from, area_to, created_at,
        products_tag!inner (
          id,
          products!inner ( id, location_id, products_catalog ( name, image_url ) )
        ),
        rfid_events_type ( event_type )
      `)
      .eq('products_tag.products.location_id', locationId)
      .gte('created_at', eventsSince)
      .order('created_at', { ascending: false }),
  ])

  const errorMsg =
    hotelProductsResult.error?.message     ??
    storeroomsResult.error?.message        ??
    zonesResult.error?.message             ??
    offlineTagsResult.error?.message       ??
    readerAssignmentsResult.error?.message ??
    tempReadingsResult.error?.message      ??
    productEventsResult.error?.message     ??
    null

  if (errorMsg) throw new Error(`Failed to fetch dashboard data: ${errorMsg}`)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hotelProducts     = (hotelProductsResult.data     ?? []) as any[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const storerooms        = (storeroomsResult.data        ?? []) as any[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const zones             = (zonesResult.data             ?? []) as any[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const offlineTagsRaw    = (offlineTagsResult.data       ?? []) as any[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const readerAssignments = (readerAssignmentsResult.data ?? []) as any[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tempReadingsRaw   = (tempReadingsResult.data      ?? []) as any[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const productEventsRaw  = (productEventsResult.data     ?? []) as any[]

  const productEvents               = normalizeProductEvents(productEventsRaw)
  const allStock                    = flattenStockRows(hotelProducts)
  const { offlineTags, staleCount } = deriveOfflineTags(offlineTagsRaw)
  const offlineStockByProduct       = buildOfflineStockMap(offlineTags)

  const { productMap, globalStatusTotals, storeroomStockMap, zoneStockCount, zoneProductIds } =
    buildProductMap(allStock, hotelProducts)

  const { stockLevels, emptyCount, lowStockCount, goodCount, emptyProducts, lowStockProducts, overstockProducts, reconVarianceProducts } =
    buildStockAnalysis(productMap, offlineStockByProduct)

  const storeroomStats   = buildStoreroomStats(storerooms, storeroomStockMap, tempReadingsRaw, readerAssignments)
  const zoneDistribution = buildZoneDistribution(zones, zoneStockCount, zoneProductIds)

  const todayStartMs              = new Date(new Date().setHours(0, 0, 0, 0)).getTime()
  const { velocity, topMovers }   = buildVelocityAndMovers(productEvents, todayStartMs)
  const summary                   = buildSummaryTotals(productMap, globalStatusTotals, storerooms, zones, offlineTags, allStock, staleCount)

  return {
    summary,
    alerts: {
      empty:                emptyCount,
      lowStock:             lowStockCount,
      good:                 goodCount,
      overstock:            overstockProducts.length,
      reconVariance:        reconVarianceProducts.length,
      emptyProducts:        emptyProducts.slice(0, ALERT_PRODUCTS_LIMIT),
      lowStockProducts:     lowStockProducts.slice(0, ALERT_PRODUCTS_LIMIT),
      overstockProducts,
      reconVarianceProducts,
      offlineTags:          offlineTags.map(toOfflineTagAlert),
      staleInTransit:       staleCount,
    },
    stockLevels,
    storerooms: storeroomStats,
    zoneDistribution,
    velocity,
    topMovers,
  }
}
