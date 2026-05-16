import type { SupabaseClient } from '@supabase/supabase-js'

export interface DraftOrderItem {
  name: string
  qty: number
}

interface ResolvedItem {
  productId: number
  productName: string
  supplierId: number | null
  supplierProductId: number | null
  unitPrice: number
  qty: number
}

interface DraftOrder {
  orderId: number
  supplierId: number | null
  supplierName: string | null
  estimatedTotal: number
  items: Array<{
    productId: number
    productName: string
    qty: number
    unitPrice: number
  }>
}

interface CreateDraftOrderResult {
  orders: DraftOrder[]
  unresolved: string[]
}

export async function createDraftOrder(
  supabase: SupabaseClient,
  locationId: number,
  createdBy: number,
  items: DraftOrderItem[]
): Promise<CreateDraftOrderResult> {
  const unresolved: string[] = []
  const resolved: ResolvedItem[] = []

  for (const item of items) {
    const { data: products, error } = await supabase
      .from('products')
      .select(`
        id, sku,
        products_catalog ( id, name ),
        supplier_products (
          id, unit_price, supplier_id,
          suppliers ( id, name )
        )
      `)
      .eq('location_id', locationId)
      .eq('supplier_products.available', true)

    if (error) throw new Error(`Failed to resolve products: ${error.message}`)

    const match = (products ?? []).find((p: any) => {
      const catalog = Array.isArray(p.products_catalog)
        ? p.products_catalog[0]
        : p.products_catalog
      const nameMatch = catalog?.name?.toLowerCase() === item.name.toLowerCase()
      const skuMatch = p.sku?.toLowerCase() === item.name.toLowerCase()
      return nameMatch || skuMatch
    })

    if (!match) {
      unresolved.push(item.name)
      continue
    }

    const catalog = Array.isArray(match.products_catalog)
      ? match.products_catalog[0]
      : match.products_catalog

    const supplierProducts: any[] = Array.isArray(match.supplier_products)
      ? match.supplier_products
      : match.supplier_products ? [match.supplier_products] : []

    const cheapest = supplierProducts
      .filter((sp: any) => sp.unit_price != null)
      .sort((a: any, b: any) => a.unit_price - b.unit_price)[0] ?? null

    resolved.push({
      productId: match.id,
      productName: catalog?.name ?? match.sku,
      supplierId: cheapest?.supplier_id ?? null,
      supplierProductId: cheapest?.id ?? null,
      unitPrice: cheapest?.unit_price ?? 0,
      qty: item.qty,
    })
  }

  if (resolved.length === 0) {
    return { orders: [], unresolved }
  }

  const groups = new Map<string, ResolvedItem[]>()
  for (const item of resolved) {
    const key = item.supplierId != null ? String(item.supplierId) : '__none__'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(item)
  }

  const orders: DraftOrder[] = []

  for (const [key, groupItems] of groups) {
    const supplierId = key !== '__none__' ? Number(key) : null

    let supplierName: string | null = null
    if (supplierId != null) {
      const { data: supplier } = await supabase
        .from('suppliers')
        .select('name')
        .eq('id', supplierId)
        .single()
      supplierName = supplier?.name ?? null
    }

    // Insert the purchase order
    const { data: orderRow, error: orderError } = await supabase
      .from('purchase_orders')
      .insert({
        location_id: locationId,
        supplier_id: supplierId,
        created_by: createdBy,
        status: 'draft',
      })
      .select('id')
      .single()

    if (orderError || !orderRow) {
      throw new Error(`Failed to create purchase order: ${orderError?.message}`)
    }

    // Bulk-insert line items
    const lineItems = groupItems.map((item) => ({
      order_id: orderRow.id,
      product_id: item.productId,
      supplier_product_id: item.supplierProductId,
      quantity: item.qty,
      unit_price: item.unitPrice,
    }))

    const { error: itemsError } = await supabase
      .from('purchase_order_items')
      .insert(lineItems)

    if (itemsError) {
      throw new Error(`Failed to insert order items: ${itemsError.message}`)
    }

    const estimatedTotal = groupItems.reduce(
      (sum, i) => sum + i.unitPrice * i.qty,
      0
    )

    orders.push({
      orderId: orderRow.id,
      supplierId,
      supplierName,
      estimatedTotal: Math.round(estimatedTotal * 100) / 100,
      items: groupItems.map((i) => ({
        productId: i.productId,
        productName: i.productName,
        qty: i.qty,
        unitPrice: i.unitPrice,
      })),
    })
  }

  return { orders, unresolved }
}
