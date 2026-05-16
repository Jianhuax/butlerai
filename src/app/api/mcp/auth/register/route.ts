import { NextRequest, NextResponse } from 'next/server'
import { storeClient } from '@/lib/mcp/client-store'

/**
 * POST /api/mcp/auth/register
 *
 * OAuth 2.0 Dynamic Client Registration (RFC 7591).
 * MCP clients (Claude Code, Claude Desktop) call this to register themselves
 * before starting the OAuth flow.
 *
 * Persists { client_id, redirect_uris } in Upstash Redis (90-day TTL) so
 * /authorize can validate the incoming redirect_uri against what was registered
 * here — preventing auth code delivery to an unregistered destination.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))

  const clientId = `parlevel-mcp-${Date.now()}`
  const redirectUris: string[] = Array.isArray(body.redirect_uris) ? body.redirect_uris : []

  for (const uri of redirectUris) {
    let parsed: URL
    try {
      parsed = new URL(uri)
    } catch {
      return NextResponse.json({ error: 'invalid_redirect_uri', error_description: `"${uri}" is not a valid URI` }, { status: 400 })
    }
    const isLocalhost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
    if (parsed.protocol !== 'https:' && !isLocalhost) {
      return NextResponse.json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris must use HTTPS (localhost is exempt)' }, { status: 400 })
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return NextResponse.json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris must use HTTP or HTTPS scheme' }, { status: 400 })
    }
  }

  // Only public clients (PKCE, no secret) are supported
  const requestedAuthMethod = body.token_endpoint_auth_method
  if (requestedAuthMethod && requestedAuthMethod !== 'none') {
    return NextResponse.json(
      { error: 'invalid_client_metadata', error_description: 'Only token_endpoint_auth_method=none (public clients) is supported' },
      { status: 400 }
    )
  }

  // Persist registration — /authorize will validate redirect_uri against this
  await storeClient({
    clientId,
    clientName: body.client_name || 'MCP Client',
    redirectUris,
    tokenEndpointAuthMethod: 'none',
    registeredAt: Date.now(),
  })

  return NextResponse.json({
    client_id: clientId,
    client_name: body.client_name || 'MCP Client',
    redirect_uris: redirectUris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none', // public clients only — PKCE required
    code_challenge_methods_supported: ['S256'],
  }, { status: 201 })
}
