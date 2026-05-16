import type { SupabaseClient } from '@supabase/supabase-js'

// ── Constants ─────────────────────────────────────────────────────────────────

const EVENT_TYPE_IDS = {
  STORED: 1,
  OUT: 2,
  TRANSFER: 3,
  DEPLOYED: 4,
  STATUS_CHANGE: 5,
} as const

type EventTypeKey = keyof typeof EVENT_TYPE_IDS

// ── Args type (documents the public function signature) ───────────────────────

export interface InventoryDeltaArgs {
  since_hours?: number
  since?: string
  until?: string
  event_type?: EventTypeKey
  storeroom_id?: number
  zone_id?: number
  group_by?: 'product' | 'location' | 'event_type'
}

// ── Main function ─────────────────────────────────────────────────────────────

export async function getInventoryDelta(
  supabase: SupabaseClient,
  locationId: number,
  args: InventoryDeltaArgs = {}
) {
  const {
    since_hours = 24,
    since,
    until,
    event_type,
    storeroom_id,
    zone_id,
    group_by = 'product',
  } = args

  // ── 1. Resolve time window ──────────────────────────────────────────────────
  const toTime = until ?? new Date().toISOString()
  const fromTime = since ?? new Date(Date.now() - since_hours * 3_600_000).toISOString()

  const hoursSpanned = Math.round(
    (new Date(toTime).getTime() - new Date(fromTime).getTime()) / 3_600_000
  )

  // ── 2. Scope to location: get all product_tag IDs for this location ─────────
  const { data: productRows, error: productErr } = await supabase
    .from('products')
    .select('products_tag(id)')
    .eq('location_id', locationId)

  if (productErr) throw new Error(`Failed to fetch products: ${productErr.message}`)

  const tagIds: number[] = (productRows ?? []).flatMap((p: any) => {
    const tags = Array.isArray(p.products_tag) ? p.products_tag : p.products_tag ? [p.products_tag] : []
    return tags.map((t: any) => t.id)
  })

  if (tagIds.length === 0) {
    return buildEmptyResult(fromTime, toTime, hoursSpanned, group_by)
  }

  // ── 3. Query rfid_events ────────────────────────────────────────────────────
  let query = supabase
    .from('rfid_events')
    .select(`
      id, event_type_id, from_location_id, to_location_id,
      area_from, area_to, created_at,
      rfid_events_type ( event_type ),
      products_tag (
        id, tag_epc,
        products (
          id, sku,
          products_catalog (
            name, size,
            units ( name, symbol )
          )
        )
      )
    `)
    .in('product_tag_id', tagIds)
    .gte('created_at', fromTime)
    .lte('created_at', toTime)
    .order('created_at', { ascending: false })

  // Optional: filter to specific event type
  if (event_type) {
    query = query.eq('event_type_id', EVENT_TYPE_IDS[event_type])
  }

  // Optional: filter to events involving a specific storeroom or zone
  if (storeroom_id) {
    query = query.or(`from_location_id.eq.${storeroom_id},to_location_id.eq.${storeroom_id}`)
  } else if (zone_id) {
    query = query.or(`from_location_id.eq.${zone_id},to_location_id.eq.${zone_id}`)
  }

  const { data: events, error: eventsErr } = await query

  if (eventsErr) throw new Error(`Failed to fetch rfid_events: ${eventsErr.message}`)

  // ── 4. Normalize rows ───────────────────────────────────────────────────────
  const rows = (events ?? []).map((row: any) => {
    const typeRow = Array.isArray(row.rfid_events_type)
      ? row.rfid_events_type[0]
      : row.rfid_events_type
    const tag = Array.isArray(row.products_tag)
      ? row.products_tag[0]
      : row.products_tag
    const product = tag
      ? Array.isArray(tag.products) ? tag.products[0] : tag.products
      : null
    const catalog = product
      ? Array.isArray(product.products_catalog) ? product.products_catalog[0] : product.products_catalog
      : null
    const unitRaw = catalog
      ? Array.isArray(catalog.units) ? catalog.units[0] : catalog.units
      : null

    return {
      eventId: row.id as number,
      eventTypeId: row.event_type_id as number,
      eventType: (typeRow?.event_type ?? String(row.event_type_id)) as string,
      fromLocationId: row.from_location_id as number | null,
      toLocationId: row.to_location_id as number | null,
      areaFrom: row.area_from as string | null,
      areaTo: row.area_to as string | null,
      occurredAt: row.created_at as string,
      tagEpc: (tag?.tag_epc ?? '') as string,
      productId: (product?.id ?? null) as number | null,
      productName: (catalog?.name ?? 'Unknown Product') as string,
      sku: (product?.sku ?? null) as string | null,
      size: (catalog?.size ?? null) as number | null,
      unit: unitRaw ? `${unitRaw.name} (${unitRaw.symbol})` : null,
    }
  })

  // ── 5. Summary counts ───────────────────────────────────────────────────────
  const summary = {
    totalEvents: rows.length,
    byEventType: {
      STORED: rows.filter(r => r.eventTypeId === EVENT_TYPE_IDS.STORED).length,
      DEPLOYED: rows.filter(r => r.eventTypeId === EVENT_TYPE_IDS.DEPLOYED).length,
      TRANSFER: rows.filter(r => r.eventTypeId === EVENT_TYPE_IDS.TRANSFER).length,
      OUT: rows.filter(r => r.eventTypeId === EVENT_TYPE_IDS.OUT).length,
      STATUS_CHANGE: rows.filter(r => r.eventTypeId === EVENT_TYPE_IDS.STATUS_CHANGE).length,
    },
  }

  // ── 6. Group results ────────────────────────────────────────────────────────
  const timeWindow = { from: fromTime, to: toTime, hoursSpanned }

  if (group_by === 'product') {
    return { window: timeWindow, summary, grouped: groupByProduct(rows) }
  }

  if (group_by === 'location') {
    return { window: timeWindow, summary, grouped: groupByLocation(rows) }
  }

  // group_by === 'event_type'
  return { window: timeWindow, summary, grouped: groupByEventType(rows) }
}

// ── Grouping types ────────────────────────────────────────────────────────────

type DeltaEvent = {
  eventId: number
  tagEpc: string
  eventType: string
  from: string | null
  to: string | null
  occurredAt: string
}

type ProductDelta = {
  productId: number
  productName: string
  sku: string | null
  size: number | null
  unit: string | null
  eventCount: number
  netChange: { stockedIn: number; deployed: number; transferred: number; removed: number; statusChanged: number }
  events: DeltaEvent[]
}

type LocationDelta = {
  locationName: string
  inbound: number
  outbound: number
  events: DeltaEvent[]
}

type EventTypeDelta = {
  eventType: string
  count: number
  events: DeltaEvent[]
}

// ── Grouping helpers ──────────────────────────────────────────────────────────

function toDeltaEvent(r: NormalizedRow) {
  return {
    eventId: r.eventId,
    tagEpc: r.tagEpc,
    eventType: r.eventType,
    from: r.areaFrom,
    to: r.areaTo,
    occurredAt: r.occurredAt,
  }
}

type NormalizedRow = {
  eventId: number
  eventTypeId: number
  eventType: string
  fromLocationId: number | null
  toLocationId: number | null
  areaFrom: string | null
  areaTo: string | null
  occurredAt: string
  tagEpc: string
  productId: number | null
  productName: string
  sku: string | null
  size: number | null
  unit: string | null
}

function groupByProduct(rows: NormalizedRow[]) {
  const map = new Map<number | string, ProductDelta>()

  for (const row of rows) {
    const key = row.productId ?? `unknown-${row.tagEpc}`
    if (!map.has(key)) {
      map.set(key, {
        productId: row.productId ?? -1,
        productName: row.productName,
        sku: row.sku,
        size: row.size,
        unit: row.unit,
        eventCount: 0,
        netChange: { stockedIn: 0, deployed: 0, transferred: 0, removed: 0, statusChanged: 0 },
        events: [],
      })
    }
    const entry = map.get(key)!
    entry.eventCount++
    entry.events.push(toDeltaEvent(row))

    if (row.eventTypeId === EVENT_TYPE_IDS.STORED)        entry.netChange.stockedIn++
    else if (row.eventTypeId === EVENT_TYPE_IDS.DEPLOYED)  entry.netChange.deployed++
    else if (row.eventTypeId === EVENT_TYPE_IDS.TRANSFER)  entry.netChange.transferred++
    else if (row.eventTypeId === EVENT_TYPE_IDS.OUT)       entry.netChange.removed++
    else if (row.eventTypeId === EVENT_TYPE_IDS.STATUS_CHANGE) entry.netChange.statusChanged++
  }

  return Array.from(map.values()).sort((a, b) => b.eventCount - a.eventCount)
}

function groupByLocation(rows: NormalizedRow[]) {
  const map = new Map<string, LocationDelta>()

  const upsert = (name: string, direction: 'inbound' | 'outbound', event: DeltaEvent) => {
    if (!name) return
    if (!map.has(name)) map.set(name, { locationName: name, inbound: 0, outbound: 0, events: [] })
    const entry = map.get(name)!
    entry[direction]++
    // avoid duplicate event entries if both from and to are the same location
    if (!entry.events.find(e => e.eventId === event.eventId)) {
      entry.events.push(event)
    }
  }

  for (const row of rows) {
    const evt = toDeltaEvent(row)
    if (row.areaFrom) upsert(row.areaFrom, 'outbound', evt)
    if (row.areaTo)   upsert(row.areaTo,   'inbound',  evt)
  }

  return Array.from(map.values()).sort((a, b) =>
    (b.inbound + b.outbound) - (a.inbound + a.outbound)
  )
}

function groupByEventType(rows: NormalizedRow[]): EventTypeDelta[] {
  const map = new Map<string, EventTypeDelta>()

  for (const row of rows) {
    const key = row.eventType
    if (!map.has(key)) map.set(key, { eventType: key, count: 0, events: [] })
    const entry = map.get(key)!
    entry.count++
    entry.events.push(toDeltaEvent(row))
  }

  return Array.from(map.values()).sort((a, b) => b.count - a.count)
}

// ── Empty result helper ───────────────────────────────────────────────────────

function buildEmptyResult(
  fromTime: string,
  toTime: string,
  hoursSpanned: number,
  group_by: string
) {
  return {
    window: { from: fromTime, to: toTime, hoursSpanned },  // 'window' key in output is intentional
    summary: {
      totalEvents: 0,
      byEventType: { STORED: 0, DEPLOYED: 0, TRANSFER: 0, OUT: 0, STATUS_CHANGE: 0 },
    },
    grouped: [],
  }
}
