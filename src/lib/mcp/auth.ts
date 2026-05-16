import { getLocalServiceClient, getCloudServiceClient } from '../supabase/smart-client'
import type { SupabaseClient } from '@supabase/supabase-js'

export interface LocationInfo {
  id: number
  name: string
}

export type McpAuthResult =
  | {
      success: true
      uid: string
      email?: string
      locationId: number
      locationIds: number[]
      locations: LocationInfo[]
      userId: number
      supabase: SupabaseClient
    }
  | { success: false; error: string }

/**
 * Plain Node.js token validation — no NextRequest/NextResponse dependencies.
 * Mirrors the logic in src/lib/auth-middleware.ts but usable in the MCP server process.
 */
export async function validateMcpToken(token: string): Promise<McpAuthResult> {
  if (!token) return { success: false, error: 'Missing token' }

  let user: any = null
  let supabase: SupabaseClient | null = null

  const localClient = getLocalServiceClient()
  const cloudClient = getCloudServiceClient()

  // Try local Supabase first
  if (localClient) {
    try {
      const { data } = await localClient.auth.getUser(token)
      if (data?.user) {
        user = data.user
        supabase = localClient
      }
    } catch {
      // Local may not be running — fall through to cloud
    }
  }

  // Try cloud Supabase
  if (!user && cloudClient) {
    try {
      const { data } = await cloudClient.auth.getUser(token)
      if (data?.user) {
        user = data.user
        supabase = cloudClient
      }
    } catch {
      // Handled below
    }
  }

  if (!user || !supabase) {
    return { success: false, error: 'Invalid or expired token' }
  }

  // Find the user row by supabase_uid
  const { data: userRow, error: userError } = await supabase
    .from('users')
    .select('id, location_id')
    .eq('supabase_uid', user.id)
    .single()

  if (userError || !userRow) {
    return { success: false, error: 'User not found' }
  }

  // Fetch all locations accessible to this user via user_locations
  const { data: userLocations, error: ulError } = await supabase
    .from('user_locations')
    .select('location_id, locations:location_id(id, name)')
    .eq('user_id', userRow.id)

  if (ulError || !userLocations || userLocations.length === 0) {
    // Fall back to the user's primary location_id if user_locations is empty
    const { data: locRow } = await supabase
      .from('locations')
      .select('id, name')
      .eq('id', userRow.location_id)
      .single()

    const locations: LocationInfo[] = locRow ? [{ id: locRow.id, name: locRow.name }] : []
    return {
      success: true,
      uid: user.id,
      email: user.email,
      locationId: userRow.location_id,
      locationIds: locations.map((l) => l.id),
      locations,
      userId: userRow.id,
      supabase,
    }
  }

  const locationsMap = new Map<number, LocationInfo>()
  for (const row of userLocations) {
    const loc = Array.isArray(row.locations) ? row.locations[0] : row.locations as any
    if (loc?.id && loc?.name) {
      locationsMap.set(loc.id, { id: loc.id, name: loc.name })
    }
  }

  const locations = [...locationsMap.values()]
  const locationIds = locations.map((l) => l.id)

  return {
    success: true,
    uid: user.id,
    email: user.email,
    locationId: userRow.location_id,
    locationIds,
    locations,
    userId: userRow.id,
    supabase,
  }
}
