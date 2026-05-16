import type { SupabaseClient } from '@supabase/supabase-js'

export async function listNotifications(
  supabase: SupabaseClient,
  locationId: number,
  statusFilter?: 'read' | 'unread'
) {
  let query = supabase
    .from('notifications')
    .select(`
      *,
      notification_types!inner (
        id, code, name, category_id,
        notification_categories!inner ( id, name )
      )
    `)
    .eq('location_id', locationId)
    .order('created_at', { ascending: false })

  if (statusFilter === 'unread') query = query.eq('is_read', false)
  else if (statusFilter === 'read') query = query.eq('is_read', true)

  const { data, error } = await query
  if (error) throw new Error(`Failed to fetch notifications: ${error.message}`)
  return data ?? []
}
