/**
 * /api/mcp — Stateless MCP transport (Vercel + any serverless platform compatible)
 *
 * Uses WebStandardStreamableHTTPServerTransport which works natively with
 * Next.js Web Request/Response — no Node.js stream shims needed.
 *
 * sessionIdGenerator: undefined → stateless mode. Each request creates a fresh
 * McpServer instance. No in-memory session map. Safe for serverless.
 */
import { type NextRequest, NextResponse } from 'next/server'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { createMcpServer } from '@/lib/mcp/server'
import { applyMcpRateLimit } from '@/lib/rate-limiter'

export const runtime = 'nodejs'
export const maxDuration = 300 // allow up to 5 min for streaming responses

function unauthorized(req: NextRequest) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin
  // WWW-Authenticate header tells MCP clients where to find OAuth metadata
  // Claude Code uses this to discover the authorization endpoints
  return NextResponse.json(
    { error: 'unauthorized', error_description: 'Authorization: Bearer <token> header is required' },
    {
      status: 401,
      headers: {
        'WWW-Authenticate': `Bearer realm="${origin}", resource_metadata="${origin}/api/mcp/.well-known/oauth-protected-resource"`,
      },
    }
  )
}

function rateLimitExceeded(reset: number) {
  const retryAfterSecs = Math.ceil((reset - Date.now()) / 1000)
  return NextResponse.json(
    {
      error: 'rate_limit_exceeded',
      error_description: 'Too many MCP requests. Please slow down and retry after the reset time.',
      retry_after: retryAfterSecs,
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(retryAfterSecs),
        'X-RateLimit-Limit': '60',
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': new Date(reset).toISOString(),
      },
    }
  )
}

async function handleMcp(req: NextRequest): Promise<Response> {
  const authHeader = req.headers.get('authorization') ?? ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''

  if (!token) return unauthorized(req)

  // Rate limit per-token using Upstash Redis (sliding window, 60 req/min).
  // Must run before creating the MCP server to avoid wasting compute on blocked requests.
  const rl = await applyMcpRateLimit(req)
  if (!rl.success) return rateLimitExceeded(rl.reset)

  // Stateless — sessionIdGenerator: undefined disables session tracking
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  })

  const server = createMcpServer(token)
  await server.connect(transport)

  // Hand the raw Web Request directly to the transport.
  // Rate limit headers are returned on 429 responses; on success the client
  // can read them from the X-RateLimit-* headers set here. We avoid cloning
  // the response body (which would break SSE streams) by appending to headers only.
  return transport.handleRequest(req).then((response) => {
    response.headers.set('X-RateLimit-Limit', String(rl.limit))
    response.headers.set('X-RateLimit-Remaining', String(rl.remaining))
    response.headers.set('X-RateLimit-Reset', new Date(rl.reset).toISOString())
    return response
  })
}

export async function POST(req: NextRequest) {
  try {
    return await handleMcp(req)
  } catch (err) {
    console.error('[MCP] POST error:', err)
    return NextResponse.json({ error: 'internal_server_error' }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  try {
    return await handleMcp(req)
  } catch (err) {
    console.error('[MCP] GET error:', err)
    return NextResponse.json({ error: 'internal_server_error' }, { status: 500 })
  }
}

export async function DELETE() {
  // Stateless mode — no sessions to clean up
  return new Response(null, { status: 200 })
}
