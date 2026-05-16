import type { SupabaseClient } from '@supabase/supabase-js'

const STATUS_AVAILABLE = 1
const LOW_STOCK_THRESHOLD = 3

export async function getInventoryStatus(
  supabase: SupabaseClient,
  locationId: number,
  category?: string
) {
  const { data: products, error } = await supabase
    .from('products')
    .select(`
      id, sku, selling_price,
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

  if (error) throw new Error(`Failed to fetch inventory status: ${error.message}`)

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

      let stockStatus: 'Empty' | 'Low Stock' | 'Good' = 'Good'
      if (quantityOnHand === 0) stockStatus = 'Empty'
      else if (quantityOnHand < LOW_STOCK_THRESHOLD) stockStatus = 'Low Stock'

      return {
        id: product.id,
        sku: product.sku,
        name: catalog?.name ?? null,
        category: productType?.name ?? null,
        quantityOnHand,
        unit: unit ? `${unit.name} (${unit.symbol})` : null,
        size: catalog?.size ?? null,
        sellingPrice: product.selling_price,
        stockStatus,
        reorderThreshold: null,
        daysSinceLastCount: null,
      }
    })
    .filter((item: any) =>
      category ? item.category?.toLowerCase() === category.toLowerCase() : true
    )
}
