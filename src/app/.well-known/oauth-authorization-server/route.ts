import { NextResponse } from 'next/server'

/**
 * GET /.well-known/oauth-authorization-server
 *
 * OAuth 2.1 Authorization Server Metadata (RFC 8414).
 * Required by MCP clients so they know where to find auth endpoints.
 * Must be at the root path — not under /api/ — for MCP clients to discover it.
 */
export async function GET() {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://app.parlevel.com'

  return NextResponse.json({
    issuer: baseUrl,
    authorization_endpoint: `${baseUrl}/api/mcp/auth/authorize`,
    token_endpoint: `${baseUrl}/api/mcp/auth/token`,
    registration_endpoint: `${baseUrl}/api/mcp/auth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['openid', 'offline_access'],
  })
}
