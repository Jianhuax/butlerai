/**
 * MCP Audit Logger
 *
 * Records every MCP tool call to the mcp_audit_log table in Supabase.
 * Uses the already-validated service-role Supabase client from auth — no new
 * client is constructed, no extra createClient() calls per request.
 *
 * All writes are fire-and-forget: a slow or failing insert never delays
 * the tool response or surfaces an error to the AI client.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

export interface AuditEntry {
  userId: number | null
  locationId: number | null
  toolName: string
  params: Record<string, unknown>
  isError: boolean
  durationMs: number | null
}

const SENSITIVE_PARAM_KEYS = new Set([
  'access_token', 'accessToken', 'token', 'refresh_token', 'refreshToken',
  'password', 'secret', 'api_key', 'apiKey', 'authorization',
])

function sanitizeParams(params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(params)) {
    out[k] = SENSITIVE_PARAM_KEYS.has(k) ? '[REDACTED]' : v
  }
  return out
}

/**
 * Write an audit entry. Fire-and-forget — never throws, never awaited by callers.
 * Errors are logged to stderr so they appear in Vercel function logs.
 */
export function logMcpToolCall(entry: AuditEntry, supabase: SupabaseClient): void {
  void supabase
    .from('mcp_audit_log')
    .insert({
      user_id:     entry.userId,
      location_id: entry.locationId,
      tool_name:   entry.toolName,
      params:      sanitizeParams(entry.params),
      is_error:    entry.isError,
      duration_ms: entry.durationMs,
    })
    .then(({ error }) => {
      if (error) {
        console.error('[MCP Audit] Failed to write audit log:', error.message, '| tool:', entry.toolName)
      }
    })
}

/**
 * Convenience wrapper: runs a tool handler, records timing + outcome, returns the result.
 *
 * @param toolName - MCP tool name (e.g. 'list_products')
 * @param params   - Tool input arguments to record
 * @param auth     - Resolved auth context; provides supabase client, userId, locationId
 * @param fn       - The tool handler to execute
 */
export async function withAudit<T>(
  toolName: string,
  params: Record<string, unknown>,
  auth: { userId: number; locationId: number; supabase: SupabaseClient },
  fn: () => Promise<T>
): Promise<T> {
  const start = Date.now()
  let isError = false
  try {
    const result = await fn()
    // Detect tool-level errors (MCP returns { isError: true } instead of throwing)
    if (result && typeof result === 'object' && (result as any).isError === true) {
      isError = true
    }
    return result
  } catch (err) {
    isError = true
    throw err
  } finally {
    logMcpToolCall(
      {
        userId:      auth.userId,
        locationId:  auth.locationId,
        toolName,
        params,
        isError,
        durationMs:  Date.now() - start,
      },
      auth.supabase
    )
  }
}
