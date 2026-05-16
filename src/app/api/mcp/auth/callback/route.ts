import { NextRequest, NextResponse } from 'next/server'
import { getLocalServiceClient, getCloudServiceClient } from '@/lib/supabase/smart-client'
import { storeCode } from '@/lib/mcp/code-store'

/**
 * GET /api/mcp/auth/callback
 *
 * Called after user successfully logs in via /mcp/connect.
 * Receives the Supabase access_token, packages it as an OAuth authorization code,
 * stores it in Redis (or memory fallback), and redirects back to the MCP client's
 * redirect_uri with the code.
 *
 * The MCP client then calls POST /api/mcp/auth/token to exchange the code for the token.
 * That exchange is server-to-server — no browser cookies, hence Redis not cookies.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl

  const accessToken = searchParams.get('access_token')
  const refreshToken = searchParams.get('refresh_token')
  const state = searchParams.get('state')
  const encodedMcpState = searchParams.get('mcp_state')

  // OAuth state is passed via URL (not cookie) because /authorize is called by
  // Claude Code's HTTP client, not the browser, so any cookie set there would
  // never arrive in the browser jar when the user hits this callback.
  if (!encodedMcpState) {
    return NextResponse.json(
      { error: 'invalid_request', error_description: 'OAuth session expired. Please try connecting again.' },
      { status: 400 }
    )
  }

  let oauthState: {
    codeChallenge: string
    redirectUri: string
    state: string
    clientId: string
    expiresAt: number
  }

  try {
    oauthState = JSON.parse(Buffer.from(encodedMcpState, 'base64url').toString())
  } catch {
    return NextResponse.json({ error: 'invalid_request', error_description: 'Malformed OAuth state' }, { status: 400 })
  }

  if (Date.now() > oauthState.expiresAt) {
    return NextResponse.json({ error: 'invalid_request', error_description: 'OAuth session expired' }, { status: 400 })
  }

  // State is validated here (server-side cookie vs. query param) — this is the correct
  // CSRF protection point for OAuth. State is not required at /token because token exchange
  // is server-to-server with PKCE; the client's own CSRF protection happens here.
  if (state !== oauthState.state) {
    return NextResponse.json({ error: 'invalid_request', error_description: 'State mismatch' }, { status: 400 })
  }

  if (!accessToken) {
    return NextResponse.json({ error: 'access_denied', error_description: 'No access token received' }, { status: 400 })
  }

  // Validate the token with Supabase
  const localClient = getLocalServiceClient()
  const cloudClient = getCloudServiceClient()
  let validUser = null

  for (const client of [localClient, cloudClient]) {
    if (!client) continue
    try {
      const { data } = await client.auth.getUser(accessToken)
      if (data?.user) { validUser = data.user; break }
    } catch {}
  }

  if (!validUser) {
    return NextResponse.json({ error: 'access_denied', error_description: 'Invalid token' }, { status: 401 })
  }

  // Issue a short-lived authorization code stored in Redis (not cookies).
  // client_id is bound here so the token endpoint can verify it matches the
  // client that initiated the flow — prevents cross-client token reuse.
  const code = crypto.randomUUID()
  await storeCode(code, {
    accessToken,
    refreshToken: refreshToken ?? '',
    codeChallenge: oauthState.codeChallenge,
    clientId: oauthState.clientId,
    redirectUri: oauthState.redirectUri,
    expiresAt: Date.now() + 5 * 60 * 1000,
  })

  const redirectUrl = new URL(oauthState.redirectUri)
  redirectUrl.searchParams.set('code', code)
  redirectUrl.searchParams.set('state', oauthState.state)

  return NextResponse.redirect(redirectUrl)
}
