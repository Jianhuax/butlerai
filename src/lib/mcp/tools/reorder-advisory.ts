import type { SupabaseClient } from '@supabase/supabase-js'

// ── Constants ─────────────────────────────────────────────────────────────────

const STATUS_AVAILABLE = 1
const STATUS_DEPLOYED  = 2
const STATUS_IN_TRANSIT = 3
const STATUS_DAMAGED   = 4

const EVENT_OUT      = 2
const EVENT_DEPLOYED = 4

const DEFAULT_PAR_LEVEL    = 3
const ASSUMED_LEAD_TIME_DAYS = 3  // days between order and delivery; used for velocity buffer

// ── Types ─────────────────────────────────────────────────────────────────────

export type Urgency = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'OK'

export interface ReorderAdvisoryArgs {
  velocity_window_days?: number
  urgency_filter?: Urgency
  category?: string
  include_ok?: boolean
}

interface SupplierInfo {
  supplierId: number
  supplierName: string
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  unitPrice: number
  minOrderQty: number
  estimatedCost: number | null
}

interface AdvisoryItem {
  productId: number
  productName: string
  sku: string | null
  category: string | null
  size: number | null
  unit: string | null
  perCase: number
  currentStock: {
    available: number
    deployed: number
    inTransit: number
    damaged: number
    total: number
  }
  parLevel: number
  parLevelSource: 'custom' | 'default'
  stockGap: number
  velocity: {
    unitsPerDay: number
    windowDays: number
    totalConsumed: number
  }
  daysOfStockRemaining: number | null
  urgency: Urgency
  suggestedOrderQty: number
  suggestedOrderCases: number
  estimatedCost: number | null
  suppliers: SupplierInfo[]
}

// ── Main function ─────────────────────────────────────────────────────────────

export async function getReorderAdvisory(
  supabase: SupabaseClient,
  locationId: number,
  args: ReorderAdvisoryArgs = {}
) {
  const {
    velocity_window_days = 14,
    urgency_filter,
    category,
    include_ok = false,
  } = args

  const velocityWindowStart = new Date(
    Date.now() - velocity_window_days * 24 * 3_600_000
  ).toISOString()

  // ── Query 1: stock snapshot + supplier info ───────────────────────────────
  // supplier_products FK: supplier_products.product_id → products.id
  // PostgREST exposes this as a reverse relation from products.
  const { data: products, error: productsErr } = await supabase
    .from('products')
    .select(`
      id, sku, cost_price, selling_price, custom_data,
      products_catalog (
        name, size, per_case,
        units ( name, symbol ),
        product_types ( name )
      ),
      products_tag (
        id,
        product_inventory_stock ( status )
      ),
      supplier_products (
        id, unit_price, min_order_qty, available,
        suppliers ( id, name, contact_name, contact_email, contact_phone )
      )
    `)
    .eq('location_id', locationId)
    .eq('status', 1)

  if (productsErr) throw new Error(`Failed to fetch products: ${productsErr.message}`)
  if (!products || products.length === 0) return buildEmptyResult(velocity_window_days)

  // ── Query 2: consumption velocity ─────────────────────────────────────────
  // Tag IDs are already in memory from Query 1 — no extra scoping call needed.
  const allTagIds: number[] = (products as any[]).flatMap((p: any) => {
    const tags = Array.isArray(p.products_tag) ? p.products_tag : p.products_tag ? [p.products_tag] : []
    return tags.map((t: any) => t.id as number)
  })

  const consumptionByTagId = new Map<number, number>()

  if (allTagIds.length > 0) {
    const { data: events, error: eventsErr } = await supabase
      .from('rfid_events')
      .select('product_tag_id, event_type_id')
      .in('product_tag_id', allTagIds)
      .in('event_type_id', [EVENT_OUT, EVENT_DEPLOYED])
      .gte('created_at', velocityWindowStart)

    if (eventsErr) throw new Error(`Failed to fetch consumption events: ${eventsErr.message}`)

    for (const ev of (events ?? [])) {
      const tagId = (ev as any).product_tag_id as number
      consumptionByTagId.set(tagId, (consumptionByTagId.get(tagId) ?? 0) + 1)
    }
  }

  // ── Compute advisory per product ──────────────────────────────────────────
  const advisories: AdvisoryItem[] = []

  for (const product of (products as any[])) {
    const catalog = Array.isArray(product.products_catalog)
      ? product.products_catalog[0]
      : product.products_catalog
    const unitRaw = catalog
      ? Array.isArray(catalog.units) ? catalog.units[0] : catalog.units
      : null
    const productType = catalog
      ? Array.isArray(catalog.product_types) ? catalog.product_types[0] : catalog.product_types
      : null

    const productName: string = catalog?.name ?? 'Unknown Product'
    const categoryName: string | null = productType?.name ?? null
    const perCase: number = catalog?.per_case ?? 1

    // Category filter
    if (category && categoryName?.toLowerCase() !== category.toLowerCase()) continue

    // ── Stock counts ──────────────────────────────────────────────────────
    const tagsArray: any[] = Array.isArray(product.products_tag)
      ? product.products_tag
      : product.products_tag ? [product.products_tag] : []

    let available = 0, deployed = 0, inTransit = 0, damaged = 0

    for (const tag of tagsArray) {
      const stockArr: any[] = Array.isArray(tag.product_inventory_stock)
        ? tag.product_inventory_stock
        : tag.product_inventory_stock ? [tag.product_inventory_stock] : []
      for (const s of stockArr) {
        const st = s.status ?? STATUS_AVAILABLE
        if (st === STATUS_AVAILABLE)  available++
        else if (st === STATUS_DEPLOYED)   deployed++
        else if (st === STATUS_IN_TRANSIT) inTransit++
        else if (st === STATUS_DAMAGED)    damaged++
      }
    }

    const total = available + deployed + inTransit + damaged

    // ── Par level ─────────────────────────────────────────────────────────
    const customParRaw = product.custom_data?.par_level
    const customPar = customParRaw !== undefined && customParRaw !== null
      ? parseInt(String(customParRaw), 10)
      : NaN
    const parLevel = !isNaN(customPar) && customPar > 0 ? customPar : DEFAULT_PAR_LEVEL
    const parLevelSource: 'custom' | 'default' = (!isNaN(customPar) && customPar > 0) ? 'custom' : 'default'

    // ── Velocity ──────────────────────────────────────────────────────────
    const tagIdsForProduct = tagsArray.map((t: any) => t.id as number)
    const totalConsumed = tagIdsForProduct.reduce(
      (sum, tid) => sum + (consumptionByTagId.get(tid) ?? 0),
      0
    )
    const unitsPerDay = totalConsumed / velocity_window_days

    // ── Days of stock remaining ───────────────────────────────────────────
    let daysOfStockRemaining: number | null
    if (available === 0) {
      daysOfStockRemaining = 0
    } else if (unitsPerDay === 0) {
      daysOfStockRemaining = null   // no consumption data — can't predict
    } else {
      daysOfStockRemaining = Math.round((available / unitsPerDay) * 10) / 10
    }

    // ── Urgency ───────────────────────────────────────────────────────────
    const urgency = computeUrgency(available, parLevel, daysOfStockRemaining)

    // Skip OK items unless requested
    if (urgency === 'OK' && !include_ok) continue
    // Apply urgency filter
    if (urgency_filter && urgency !== urgency_filter) continue

    // ── Suggested order quantity ──────────────────────────────────────────
    const stockGap = Math.max(parLevel - available, 0)
    const velocityBuffer = unitsPerDay > 0
      ? Math.ceil(unitsPerDay * ASSUMED_LEAD_TIME_DAYS)
      : 0
    const minOrderQtyFromSupplier = getMinOrderQty(product.supplier_products)
    const rawOrderQty = Math.max(stockGap, velocityBuffer, minOrderQtyFromSupplier, 1)
    const suggestedOrderCases = Math.ceil(rawOrderQty / perCase)
    const suggestedOrderQty = suggestedOrderCases * perCase

    // ── Suppliers ─────────────────────────────────────────────────────────
    const suppliers = buildSupplierList(product.supplier_products, suggestedOrderQty)

    // ── Estimated cost (best supplier or cost_price fallback) ─────────────
    const estimatedCost = suppliers.length > 0
      ? suppliers[0].estimatedCost
      : product.cost_price != null
        ? Math.round(suggestedOrderQty * product.cost_price * 100) / 100
        : null

    advisories.push({
      productId: product.id,
      productName,
      sku: product.sku ?? null,
      category: categoryName,
      size: catalog?.size ?? null,
      unit: unitRaw ? `${unitRaw.name} (${unitRaw.symbol})` : null,
      perCase,
      currentStock: { available, deployed, inTransit, damaged, total },
      parLevel,
      parLevelSource,
      stockGap,
      velocity: { unitsPerDay: Math.round(unitsPerDay * 100) / 100, windowDays: velocity_window_days, totalConsumed },
      daysOfStockRemaining,
      urgency,
      suggestedOrderQty,
      suggestedOrderCases,
      estimatedCost,
      suppliers,
    })
  }

  // Sort: CRITICAL → HIGH → MEDIUM → LOW → OK, then by daysRemaining asc within tier
  const URGENCY_ORDER: Record<Urgency, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, OK: 4 }
  advisories.sort((a, b) => {
    const tierDiff = URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency]
    if (tierDiff !== 0) return tierDiff
    const aD = a.daysOfStockRemaining ?? Infinity
    const bD = b.daysOfStockRemaining ?? Infinity
    return aD - bD
  })

  // ── Summary ───────────────────────────────────────────────────────────────
  const counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, OK: 0 }
  for (const a of advisories) counts[a.urgency]++

  const estimatedReorderCost = advisories.reduce((sum, a) => {
    return a.estimatedCost != null ? sum + a.estimatedCost : sum
  }, 0)

  const productsWithNoSupplier = advisories.filter(a => a.suppliers.length === 0).length

  return {
    generatedAt: new Date().toISOString(),
    velocityWindowDays: velocity_window_days,
    summary: {
      totalProducts: advisories.length,
      actionRequired: advisories.filter(a => a.urgency !== 'OK').length,
      criticalCount: counts.CRITICAL,
      highCount: counts.HIGH,
      mediumCount: counts.MEDIUM,
      lowCount: counts.LOW,
      okCount: counts.OK,
      estimatedReorderCost: Math.round(estimatedReorderCost * 100) / 100,
      productsWithNoSupplier,
    },
    advisories,
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function computeUrgency(
  available: number,
  parLevel: number,
  daysRemaining: number | null
): Urgency {
  if (available === 0) return 'CRITICAL'
  if (available < parLevel && daysRemaining !== null && daysRemaining < 3) return 'HIGH'
  if (available < parLevel) return 'MEDIUM'
  if (daysRemaining !== null && daysRemaining < 7) return 'LOW'
  return 'OK'
}

function getMinOrderQty(supplierProducts: any): number {
  const arr: any[] = Array.isArray(supplierProducts)
    ? supplierProducts
    : supplierProducts ? [supplierProducts] : []
  const available = arr.filter((sp: any) => sp.available !== false)
  if (available.length === 0) return 1
  return Math.min(...available.map((sp: any) => sp.min_order_qty ?? 1))
}

function buildSupplierList(supplierProducts: any, orderQty: number): SupplierInfo[] {
  const arr: any[] = Array.isArray(supplierProducts)
    ? supplierProducts
    : supplierProducts ? [supplierProducts] : []

  return arr
    .filter((sp: any) => sp.available !== false)
    .map((sp: any) => {
      const supplier = Array.isArray(sp.suppliers) ? sp.suppliers[0] : sp.suppliers
      const unitPrice: number = parseFloat(sp.unit_price) ?? 0
      const effectiveQty = Math.max(orderQty, sp.min_order_qty ?? 1)
      return {
        supplierId: supplier?.id ?? sp.supplier_id,
        supplierName: supplier?.name ?? 'Unknown Supplier',
        contactName: supplier?.contact_name ?? null,
        contactEmail: supplier?.contact_email ?? null,
        contactPhone: supplier?.contact_phone ?? null,
        unitPrice,
        minOrderQty: sp.min_order_qty ?? 1,
        estimatedCost: unitPrice > 0
          ? Math.round(effectiveQty * unitPrice * 100) / 100
          : null,
      }
    })
    // Sort cheapest first
    .sort((a, b) => (a.unitPrice ?? Infinity) - (b.unitPrice ?? Infinity))
}

function buildEmptyResult(velocityWindowDays: number) {
  return {
    generatedAt: new Date().toISOString(),
    velocityWindowDays,
    summary: {
      totalProducts: 0,
      actionRequired: 0,
      criticalCount: 0,
      highCount: 0,
      mediumCount: 0,
      lowCount: 0,
      okCount: 0,
      estimatedReorderCost: 0,
      productsWithNoSupplier: 0,
    },
    advisories: [],
  }
}
