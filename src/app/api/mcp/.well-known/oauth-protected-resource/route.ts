import { NextResponse } from 'next/server'

/**
 * GET /api/mcp/.well-known/oauth-protected-resource
 *
 * RFC 9728 — OAuth 2.0 Protected Resource Metadata.
 * MCP clients (Claude Code, Claude Desktop) fetch this after receiving a 401
 * with WWW-Authenticate: Bearer resource_metadata="..." to discover the
 * authorization server endpoints.
 */
export async function GET() {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://app.parlevel.com'

  return NextResponse.json({
    resource: `${baseUrl}/api/mcp`,
    authorization_servers: [`${baseUrl}`],
    bearer_methods_supported: ['header'],
    resource_signing_alg_values_supported: ['RS256'],
  })
}
