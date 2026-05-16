import type { SupabaseClient } from '@supabase/supabase-js'

// ── Types ──────────────────────────────────────────────────────────────────────

export interface GuestRow {
  id: number
  name: string
  phone: string | null
  email: string | null
  preferenceCount: number
}

export interface GuestPreference {
  id: number
  productTypeId: number
  productTypeName: string
  level: 'favorite' | 'like' | 'dislike' | 'allergic'
  notes: string | null
  matchingProducts: { id: number; name: string }[]
}

export interface GuestWithPreferences {
  id: number
  name: string
  phone: string | null
  email: string | null
  preferences: GuestPreference[]
}

// ── list_guests ────────────────────────────────────────────────────────────────

/**
 * Returns all guests at the location, optionally filtered by partial name.
 * Each row includes a preference count so the AI can indicate how much
 * history is on file for a guest.
 */
export async function listGuests(
  supabase: SupabaseClient,
  locationId: number,
  search?: string
): Promise<{ guests: GuestRow[]; total: number }> {
  let query = supabase
    .from('guests')
    .select('id, name, phone, email, guest_drink_preferences(count)', { count: 'exact' })
    .eq('location_id', locationId)
    .order('name')
    .limit(50)

  if (search?.trim()) {
    query = query.ilike('name', `%${search.trim()}%`)
  }

  const { data, error, count } = await query

  if (error) throw new Error(`Failed to list guests: ${error.message}`)

  const guests: GuestRow[] = (data ?? []).map((g: any) => ({
    id: g.id,
    name: g.name,
    phone: g.phone ?? null,
    email: g.email ?? null,
    preferenceCount: Array.isArray(g.guest_drink_preferences)
      ? (g.guest_drink_preferences[0]?.count ?? 0)
      : 0,
  }))

  return { guests, total: count ?? guests.length }
}

// ── get_guest_preferences ──────────────────────────────────────────────────────

/**
 * Returns a guest's saved drink preferences with currently stocked products
 * that match each preference's product type. Can look up by guest_id or partial name.
 * If multiple guests match the name, returns the list for the caller to disambiguate.
 */
export async function getGuestPreferences(
  supabase: SupabaseClient,
  locationId: number,
  args: { guest_id?: number; name?: string }
): Promise<
  | { match: 'single'; guest: GuestWithPreferences }
  | { match: 'multiple'; guests: GuestRow[] }
  | { match: 'none' }
> {
  // ── Resolve guest ────────────────────────────────────────────────────────────
  let guestId = args.guest_id

  if (!guestId) {
    if (!args.name?.trim()) throw new Error('Provide guest_id or name')

    const { data: candidates, error } = await supabase
      .from('guests')
      .select('id, name, phone, email, guest_drink_preferences(count)')
      .eq('location_id', locationId)
      .ilike('name', `%${args.name.trim()}%`)
      .limit(10)

    if (error) throw new Error(`Guest lookup failed: ${error.message}`)
    if (!candidates || candidates.length === 0) return { match: 'none' }

    if (candidates.length > 1) {
      return {
        match: 'multiple',
        guests: candidates.map((g: any) => ({
          id: g.id,
          name: g.name,
          phone: g.phone ?? null,
          email: g.email ?? null,
          preferenceCount: Array.isArray(g.guest_drink_preferences)
            ? (g.guest_drink_preferences[0]?.count ?? 0)
            : 0,
        })),
      }
    }

    guestId = candidates[0].id
  }

  // ── Fetch guest + preferences ──────────────────────────────────────────────
  const { data: guestData, error: guestErr } = await supabase
    .from('guests')
    .select('id, name, phone, email')
    .eq('id', guestId)
    .eq('location_id', locationId)
    .single()

  if (guestErr || !guestData) throw new Error('Guest not found')

  const { data: prefs, error: prefErr } = await supabase
    .from('guest_drink_preferences')
    .select('id, product_type_id, preference_level, notes, product_types(id, name)')
    .eq('guest_id', guestId)

  if (prefErr) throw new Error(`Failed to load preferences: ${prefErr.message}`)

  // Sort so allergic always comes first — safety-critical
  const sorted = (prefs ?? []).sort((a: any, b: any) => {
    if (a.preference_level === 'allergic') return -1
    if (b.preference_level === 'allergic') return 1
    return 0
  })

  // ── Match stocked products for each preference by product_type_id ─────────
  const preferencesWithProducts: GuestPreference[] = await Promise.all(
    sorted.map(async (pref: any) => {
      const productTypeName = pref.product_types?.name ?? String(pref.product_type_id)

      const { data: products } = await supabase
        .from('products_catalog')
        .select('id, name')
        .eq('location_id', locationId)
        .eq('product_type_id', pref.product_type_id)
        .limit(5)

      return {
        id: pref.id,
        productTypeId: pref.product_type_id,
        productTypeName,
        level: pref.preference_level as GuestPreference['level'],
        notes: pref.notes ?? null,
        matchingProducts: (products ?? []).map((p: any) => ({ id: p.id, name: p.name })),
      }
    })
  )

  return {
    match: 'single',
    guest: {
      id: guestData.id,
      name: guestData.name,
      phone: guestData.phone ?? null,
      email: guestData.email ?? null,
      preferences: preferencesWithProducts,
    },
  }
}

// ── upsert_guest_preference ────────────────────────────────────────────────────

/**
 * Creates or updates a guest drink preference (one row per guest+product_type).
 * Resolves guest by name OR guest_id, and product type by name (partial, case-insensitive).
 * Returns the saved record for verbal confirmation.
 */
export async function upsertGuestPreference(
  supabase: SupabaseClient,
  locationId: number,
  args: {
    guest_id?: number
    guest_name?: string
    product_type_name: string
    level: 'favorite' | 'like' | 'dislike' | 'allergic'
    notes?: string
  }
): Promise<{
  guestName: string
  productTypeName: string
  level: string
  notes: string | null
  isAllergy: boolean
} | { match: 'multiple_guests'; guests: GuestRow[] }> {

  // ── Resolve guest ────────────────────────────────────────────────────────────
  let guest: { id: number; name: string } | null = null

  if (args.guest_id) {
    const { data, error } = await supabase
      .from('guests')
      .select('id, name')
      .eq('id', args.guest_id)
      .eq('location_id', locationId)
      .single()
    if (error || !data) throw new Error('Guest not found at this location')
    guest = data
  } else if (args.guest_name?.trim()) {
    const { data: candidates, error } = await supabase
      .from('guests')
      .select('id, name, phone, email')
      .eq('location_id', locationId)
      .ilike('name', `%${args.guest_name.trim()}%`)
      .limit(10)

    if (error) throw new Error(`Guest lookup failed: ${error.message}`)
    if (!candidates || candidates.length === 0) throw new Error(`No guest found matching "${args.guest_name}"`)

    if (candidates.length > 1) {
      return {
        match: 'multiple_guests',
        guests: candidates.map((g: any) => ({
          id: g.id,
          name: g.name,
          phone: g.phone ?? null,
          email: g.email ?? null,
          preferenceCount: 0,
        })),
      }
    }

    guest = candidates[0]
  } else {
    throw new Error('Provide guest_id or guest_name')
  }

  // ── Resolve product type by partial name (scoped to location) ────────────────
  const { data: typeMatches, error: typeErr } = await supabase
    .from('product_types')
    .select('id, name')
    .eq('location_id', locationId)
    .ilike('name', `%${args.product_type_name.trim()}%`)

  if (typeErr) throw new Error(`Product type lookup failed: ${typeErr.message}`)

  if (!typeMatches || typeMatches.length === 0) {
    throw new Error(
      `No product type found matching "${args.product_type_name}" at this location. ` +
      `Try a broader category name like "Wine", "Beer", or "Spirits".`
    )
  }

  if (typeMatches.length > 1) {
    const names = typeMatches.map((t: any) => t.name).join(', ')
    throw new Error(
      `Multiple product types match "${args.product_type_name}": ${names}. ` +
      `Please be more specific.`
    )
  }

  const productType = typeMatches[0]

  // ── Upsert preference ────────────────────────────────────────────────────────
  const { data: saved, error: upsertErr } = await supabase
    .from('guest_drink_preferences')
    .upsert(
      {
        guest_id: guest.id,
        product_type_id: productType.id,
        preference_level: args.level,
        notes: args.notes?.trim() ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'guest_id,product_type_id' }
    )
    .select('preference_level, notes')
    .single()

  if (upsertErr || !saved) throw new Error(`Failed to save preference: ${upsertErr?.message}`)

  return {
    guestName: guest.name,
    productTypeName: productType.name,
    level: saved.preference_level,
    notes: saved.notes ?? null,
    isAllergy: saved.preference_level === 'allergic',
  }
}
