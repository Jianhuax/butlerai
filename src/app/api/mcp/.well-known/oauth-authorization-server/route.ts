import { NextResponse } from 'next/server'

/**
 * GET /api/mcp/.well-known/oauth-authorization-server
 *
 * Claude Code (VS Code) derives the discovery URL relative to the MCP server URL.
 * Since MCP is at /api/mcp, Claude Code looks here instead of the root /.well-known/.
 * Both paths serve the same metadata.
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
