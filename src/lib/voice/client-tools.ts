"use client"

/**
 * Retrieves the Supabase access token stored in localStorage at sign-in/sign-up time.
 * Returns null if not found (unauthenticated).
 */
function getToken(): string | null {
  if (typeof window === 'undefined') return null
  return localStorage.getItem('parlevel-voice-token')
}

/**
 * Calls a named tool on the server-side voice bridge (/api/voice/tool-call).
 * Attaches the stored Bearer token on every request so a refreshed token is
 * always used without needing to restart the session.
 */
async function callTool(
  tool_name: string,
  args: Record<string, unknown> = {}
): Promise<string> {
  const token = getToken()
  if (!token) return JSON.stringify({ error: 'Not authenticated' })

  try {
    const res = await fetch('/api/voice/tool-call', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ tool_name, args }),
    })
    const data = await res.json()
    if (!res.ok) return JSON.stringify({ error: data.error ?? 'Tool call failed' })
    return data.result as string
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error'
    return JSON.stringify({ error: message })
  }
}

/**
 * Client tools registered with the ElevenLabs SDK at startSession() time.
 * Each key must exactly match a Client Tool name declared in the ElevenLabs
 * agent dashboard. The SDK passes tool parameters as the first argument and
 * expects a Promise<string | number | void> in return.
 */
export const voiceClientTools = {
  get_dashboard_summary: (args: Record<string, unknown>) => callTool('get_dashboard_summary', args),
  list_products:         (args: Record<string, unknown>) => callTool('list_products',         args),
  list_storerooms:       (_args: Record<string, unknown>) => callTool('list_storerooms'),
  list_notifications:    (args: Record<string, unknown>) => callTool('list_notifications',    args),
  get_inventory_status:  (args: Record<string, unknown>) => callTool('get_inventory_status',  args),
  get_low_stock_alerts:  (_args: Record<string, unknown>) => callTool('get_low_stock_alerts'),
  get_reorder_advisory:  (args: Record<string, unknown>) => callTool('get_reorder_advisory',  args),
  get_inventory_delta:   (args: Record<string, unknown>) => callTool('get_inventory_delta',   args),
  create_draft_order:       (args: Record<string, unknown>) => callTool('create_draft_order',       args),
  get_order_history:        (args: Record<string, unknown>) => callTool('get_order_history',        args),
  list_guests:              (args: Record<string, unknown>) => callTool('list_guests',              args),
  get_guest_preferences:    (args: Record<string, unknown>) => callTool('get_guest_preferences',    args),
  upsert_guest_preference:  (args: Record<string, unknown>) => callTool('upsert_guest_preference',  args),
} as const
