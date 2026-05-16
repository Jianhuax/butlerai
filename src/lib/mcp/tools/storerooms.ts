import type { SupabaseClient } from '@supabase/supabase-js'

export async function listStorerooms(supabase: SupabaseClient, locationId: number) {
  const { data, error } = await supabase
    .from('storerooms')
    .select(`
      id, location_id, name, location, reader_serial, custom_data,
      requires_temperature_tag, temperature_tag_id, status,
      product_inventory_stock (
        id, product_tag_id, updated_at,
        product_inventory_status ( id, name ),
        inventory_bottle_stock ( id, remaining_percentage, remaining_volume ),
        products_tag (
          id, tag_id, tag_epc, tag_user_data, product_id, rfid_type_id,
          rfid_types ( id, name ),
          products (
            id, location_id, product_id, is_per_bottle,
            products_catalog (
              id, name, per_case, size, image_url, unit_id,
              units ( id, name, symbol )
            )
          )
        )
      )
    `)
    .eq('location_id', locationId)
    .eq('status', 1)
    .order('name')

  if (error) throw new Error(`Failed to fetch storerooms: ${error.message}`)
  return data ?? []
}
