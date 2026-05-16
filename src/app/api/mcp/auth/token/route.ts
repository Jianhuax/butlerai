import { NextRequest, NextResponse } from 'next/server'
import { consumeCode } from '@/lib/mcp/code-store'

/**
 * POST /api/mcp/auth/token
 *
 * OAuth 2.1 Token endpoint.
 * Called server-to-server by the MCP client — no browser cookies available.
 * Authorization codes are retrieved from Redis (via consumeCode), not cookies.
 *
 * Supports:
 *   - grant_type=authorization_code  (initial token exchange with PKCE verification)
 *   - grant_type=refresh_token       (token refresh via Supabase)
 */
export async function POST(req: NextRequest) {
  let body: Record<string, string>

  const contentType = req.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    body = await req.json()
  } else {
    // application/x-www-form-urlencoded (standard OAuth)
    const text = await req.text()
    body = Object.fromEntries(new URLSearchParams(text))
  }

  const { grant_type, code, code_verifier, redirect_uri, refresh_token, client_id } = body

  // ── Authorization Code Exchange ─────────────────────────────────────────────
  if (grant_type === 'authorization_code') {
    if (!code || !code_verifier || !client_id || !redirect_uri) {
      return NextResponse.json(
        { error: 'invalid_request', error_description: 'Missing required parameters: code, code_verifier, client_id, redirect_uri' },
        { status: 400 }
      )
    }

    // Retrieve and atomically delete the code from Redis (single-use)
    const codeData = await consumeCode(code)
    if (!codeData) {
      return NextResponse.json(
        { error: 'invalid_grant', error_description: 'Authorization code not found or expired' },
        { status: 400 }
      )
    }

    if (Date.now() > codeData.expiresAt) {
      return NextResponse.json(
        { error: 'invalid_grant', error_description: 'Authorization code expired' },
        { status: 400 }
      )
    }

    // Verify client binding — the client presenting the code must be the one
    // that initiated the flow. Prevents a stolen code being redeemed by a different client.
    if (codeData.clientId !== client_id) {
      return NextResponse.json(
        { error: 'invalid_grant', error_description: 'client_id does not match the one that requested this authorization code' },
        { status: 400 }
      )
    }

    // RFC 6749 §4.1.3: redirect_uri must be present and identical to the one used in /authorize
    if (redirect_uri !== codeData.redirectUri) {
      return NextResponse.json(
        { error: 'invalid_grant', error_description: 'redirect_uri does not match the one used in the authorization request' },
        { status: 400 }
      )
    }

    // Verify PKCE: SHA-256(code_verifier) must equal stored code_challenge
    const encoder = new TextEncoder()
    const hashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(code_verifier))
    const computedChallenge = btoa(String.fromCharCode(...new Uint8Array(hashBuffer)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '')

    if (computedChallenge !== codeData.codeChallenge) {
      return NextResponse.json(
        { error: 'invalid_grant', error_description: 'PKCE verification failed' },
        { status: 400 }
      )
    }

    return NextResponse.json({
      access_token: codeData.accessToken,
      refresh_token: codeData.refreshToken,
      token_type: 'Bearer',
      expires_in: 3600,
    })
  }

  // ── Refresh Token ───────────────────────────────────────────────────────────
  if (grant_type === 'refresh_token') {
    if (!refresh_token || !client_id) {
      return NextResponse.json(
        { error: 'invalid_request', error_description: 'Missing required parameters: refresh_token, client_id' },
        { status: 400 }
      )
    }

    const { createClient } = await import('@supabase/supabase-js')
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_LOCAL_SUPABASE_URL || ''
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_LOCAL_SUPABASE_ANON_KEY || ''

    if (!supabaseUrl || !supabaseAnonKey) {
      return NextResponse.json({ error: 'server_error', error_description: 'Supabase not configured' }, { status: 500 })
    }

    const client = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    // refreshSession returns a new rotated refresh token — Supabase handles rotation natively.
    // The old refresh_token is invalidated server-side after this call.
    const { data, error } = await client.auth.refreshSession({ refresh_token })

    if (error || !data.session) {
      return NextResponse.json(
        { error: 'invalid_grant', error_description: 'Refresh token invalid or expired' },
        { status: 400 }
      )
    }

    return NextResponse.json({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      token_type: 'Bearer',
      expires_in: data.session.expires_in ?? 3600,
    })
  }

  return NextResponse.json(
    { error: 'unsupported_grant_type', error_description: `Unsupported grant_type: ${grant_type}` },
    { status: 400 }
  )
}
