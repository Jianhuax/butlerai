import type { SupabaseClient } from '@supabase/supabase-js'

const ORDER_HISTORY_LIMIT = 50

interface OrderHistoryItem {
  productId: number
  productName: string | null
  qty: number
  unitPrice: number
}

interface OrderHistoryEntry {
  orderId: number
  status: string
  supplierId: number | null
  supplierName: string | null
  createdAt: string
  totalCost: number
  items: OrderHistoryItem[]
}

export async function getOrderHistory(
  supabase: SupabaseClient,
  locationId: number,
  dateFrom?: string,
  dateTo?: string
): Promise<OrderHistoryEntry[]> {
  let query = supabase
    .from('purchase_orders')
    .select(`
      id, status, supplier_id, created_at,
      suppliers ( name ),
      purchase_order_items (
        product_id, quantity, unit_price,
        products (
          products_catalog ( name )
        )
      )
    `)
    .eq('location_id', locationId)
    .order('created_at', { ascending: false })
    .limit(ORDER_HISTORY_LIMIT)

  if (dateFrom) {
    query = query.gte('created_at', dateFrom)
  }
  if (dateTo) {
    // Include the entire end day by shifting to start of next day
    const endOfDay = new Date(dateTo)
    endOfDay.setDate(endOfDay.getDate() + 1)
    query = query.lt('created_at', endOfDay.toISOString().split('T')[0])
  }

  const { data: orders, error } = await query

  if (error) throw new Error(`Failed to fetch order history: ${error.message}`)

  return (orders ?? []).map((order: any) => {
    const supplier = Array.isArray(order.suppliers)
      ? order.suppliers[0]
      : order.suppliers

    const rawItems: any[] = Array.isArray(order.purchase_order_items)
      ? order.purchase_order_items
      : order.purchase_order_items ? [order.purchase_order_items] : []

    const items: OrderHistoryItem[] = rawItems.map((item: any) => {
      const product = Array.isArray(item.products) ? item.products[0] : item.products
      const catalog = Array.isArray(product?.products_catalog)
        ? product.products_catalog[0]
        : product?.products_catalog

      return {
        productId: item.product_id,
        productName: catalog?.name ?? null,
        qty: item.quantity,
        unitPrice: item.unit_price,
      }
    })

    const totalCost = Math.round(
      items.reduce((sum, i) => sum + i.unitPrice * i.qty, 0) * 100
    ) / 100

    return {
      orderId: order.id,
      status: order.status,
      supplierId: order.supplier_id ?? null,
      supplierName: supplier?.name ?? null,
      createdAt: order.created_at,
      totalCost,
      items,
    }
  })
}
