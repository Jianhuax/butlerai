import type { SupabaseClient } from '@supabase/supabase-js'

const STATUS_AVAILABLE = 1
const DEFAULT_PAR_THRESHOLD = 3

export async function getLowStockAlerts(
  supabase: SupabaseClient,
  locationId: number
) {
  const { data: products, error } = await supabase
    .from('products')
    .select(`
      id, sku,
      products_catalog (
        name, size,
        units ( name, symbol ),
        product_types ( name )
      ),
      products_tag (
        product_inventory_stock ( status )
      )
    `)
    .eq('location_id', locationId)

  if (error) throw new Error(`Failed to fetch low stock alerts: ${error.message}`)

  return (products ?? [])
    .map((product: any) => {
      const catalog = Array.isArray(product.products_catalog)
        ? product.products_catalog[0]
        : product.products_catalog
      const unit = Array.isArray(catalog?.units) ? catalog.units[0] : catalog?.units
      const productType = Array.isArray(catalog?.product_types)
        ? catalog.product_types[0]
        : catalog?.product_types

      const tagsArray = Array.isArray(product.products_tag)
        ? product.products_tag
        : product.products_tag ? [product.products_tag] : []

      let quantityOnHand = 0
      tagsArray.forEach((tag: any) => {
        const stockArray = Array.isArray(tag.product_inventory_stock)
          ? tag.product_inventory_stock
          : tag.product_inventory_stock ? [tag.product_inventory_stock] : []
        stockArray.forEach((stock: any) => {
          if ((stock.status ?? STATUS_AVAILABLE) === STATUS_AVAILABLE) quantityOnHand++
        })
      })

      const parThreshold = DEFAULT_PAR_THRESHOLD
      const percentBelowPar = parThreshold > 0
        ? Math.round(((parThreshold - quantityOnHand) / parThreshold) * 100)
        : 0

      return {
        id: product.id,
        sku: product.sku,
        name: catalog?.name ?? null,
        category: productType?.name ?? null,
        unit: unit ? `${unit.name} (${unit.symbol})` : null,
        size: catalog?.size ?? null,
        quantityOnHand,
        parThreshold,
        percentBelowPar,
        stockStatus: quantityOnHand === 0 ? 'Empty' : 'Low Stock',
      }
    })
    .filter((item: any) => item.quantityOnHand < item.parThreshold)
    .sort((a: any, b: any) => a.quantityOnHand - b.quantityOnHand)
}
