import type { SupabaseClient } from '@supabase/supabase-js'

const STATUS = {
  AVAILABLE: 1,
  DEPLOYED: 2,
  IN_TRANSIT: 3,
  DAMAGED: 4,
  RETIRED: 5,
  LOST: 6,
  SOLD: 8,
} as const

const LOW_STOCK_THRESHOLD = 3

export async function listProducts(
  supabase: SupabaseClient,
  locationId: number,
  statusFilter?: 'Empty' | 'Low Stock' | 'Good'
) {
  const { data: offlineTagsData } = await supabase.rpc('get_offline_product_tag', {
    location_id_param: locationId,
  })
  const offlineTags: any[] = offlineTagsData ?? []

  const { data: products, error } = await supabase
    .from('products')
    .select(`
      id, product_id, barcode, cost_price, selling_price, custom_data,
      created_at, location_id, is_per_bottle, sku,
      products_catalog ( name, size, image_url, per_case, units ( name, symbol ) ),
      products_tag (
        id,
        product_inventory_stock ( id, status )
      )
    `)
    .eq('location_id', locationId)

  if (error) throw new Error(`Failed to fetch products: ${error.message}`)

  const transformed = (products ?? [])
    .sort((a: any, b: any) => {
      const catalogA = Array.isArray(a.products_catalog) ? a.products_catalog[0] : a.products_catalog
      const catalogB = Array.isArray(b.products_catalog) ? b.products_catalog[0] : b.products_catalog
      return (catalogB?.name ?? '').localeCompare(catalogA?.name ?? '')
    })
    .map((product: any) => {
      const catalogArray = Array.isArray(product.products_catalog)
        ? product.products_catalog
        : [product.products_catalog].filter(Boolean)
      const catalog = catalogArray[0] ?? null
      const unitsArray = Array.isArray(catalog?.units) ? catalog.units : catalog?.units ? [catalog.units] : []

      const statusBreakdown = { available: 0, deployed: 0, inTransit: 0, damaged: 0, retired: 0, lost: 0, sold: 0 }
      const tagsArray = Array.isArray(product.products_tag)
        ? product.products_tag
        : product.products_tag ? [product.products_tag] : []

      tagsArray.forEach((tag: any) => {
        const stockArray = Array.isArray(tag.product_inventory_stock)
          ? tag.product_inventory_stock
          : tag.product_inventory_stock ? [tag.product_inventory_stock] : []
        stockArray.forEach((stock: any) => {
          const s = stock.status ?? STATUS.AVAILABLE
          if (s === STATUS.AVAILABLE) statusBreakdown.available++
          else if (s === STATUS.DEPLOYED) statusBreakdown.deployed++
          else if (s === STATUS.IN_TRANSIT) statusBreakdown.inTransit++
          else if (s === STATUS.DAMAGED) statusBreakdown.damaged++
          else if (s === STATUS.RETIRED) statusBreakdown.retired++
          else if (s === STATUS.LOST) statusBreakdown.lost++
          else if (s === STATUS.SOLD) statusBreakdown.sold++
        })
      })

      const totalStock = Object.values(statusBreakdown).reduce((a, b) => a + b, 0)
      const offlineStock = offlineTags.filter(
        (tag: any) => tag.product_id === product.id && tag.tag_status === 'Offline'
      ).length
      const displayStock = statusBreakdown.available + statusBreakdown.deployed + offlineStock

      let status: 'Empty' | 'Low Stock' | 'Good' = 'Good'
      if (displayStock === 0) status = 'Empty'
      else if (displayStock < LOW_STOCK_THRESHOLD) status = 'Low Stock'

      const totalValue = Math.round(totalStock * (product.selling_price ?? 0) * 100) / 100

      return {
        id: product.id,
        sku: product.sku,
        barcode: product.barcode,
        isPerBottle: product.is_per_bottle,
        costPrice: product.cost_price,
        sellingPrice: product.selling_price,
        products_catalog: catalog ? { ...catalog, units: unitsArray } : null,
        stock: statusBreakdown.available,
        totalStock,
        offlineStock,
        totalValue,
        status,
        statusBreakdown,
      }
    })

  if (statusFilter) return transformed.filter((p: any) => p.status === statusFilter)
  return transformed
}
