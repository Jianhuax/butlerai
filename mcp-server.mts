/**
 * PAR Level MCP Server — HTTP entrypoint on port 3001
 * Implements OAuth 2.1 with PKCE — token is read from Authorization header,
 * never from tool arguments.
 *
 * Run with: npm run mcp
 */

// MUST be first import — loads .env into process.env before any other module initializes
import './mcp-env.mts'

import http from 'http'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createMcpServer } from './src/lib/mcp/server.js'

// Simple in-memory rate limiter
class InMemoryRateLimiter {
  private store = new Map<string, { count: number; resetAt: number }>()

  async limit(identifier: string, limit: number, windowMs: number) {
    const now = Date.now()
    const entry = this.store.get(identifier)
    if (!entry || now > entry.resetAt) {
      this.store.set(identifier, { count: 1, resetAt: now + windowMs })
      return { success: true, remaining: limit - 1 }
    }
    if (entry.count >= limit) return { success: false, remaining: 0 }
    entry.count++
    return { success: true, remaining: limit - entry.count }
  }

  cleanup() {
    const now = Date.now()
    for (const [key, entry] of this.store.entries()) {
      if (now > entry.resetAt) this.store.delete(key)
    }
  }
}

const limiter = new InMemoryRateLimiter()
setInterval(() => limiter.cleanup(), 5 * 60 * 1000)

const PORT = parseInt(process.env.MCP_SERVER_PORT ?? '3001', 10)

// Session map: sessionId → transport
const sessions = new Map<string, StreamableHTTPServerTransport>()

const httpServer = http.createServer(async (req, res) => {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id')

  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`)
  if (!url.pathname.startsWith('/mcp')) {
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Not found' }))
    return
  }

  // Extract Bearer token from Authorization header
  const authHeader = (req.headers['authorization'] as string) ?? ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''

  // Rate limit per token prefix or IP
  const identifier = token
    ? `mcp:${token.slice(0, 20)}`
    : `ip:${req.socket.remoteAddress ?? 'unknown'}`

  const rateResult = await limiter.limit(identifier, 60, 60_000)
  if (!rateResult.success) {
    res.writeHead(429, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Rate limit exceeded' }))
    return
  }

  try {
    const sessionId = req.headers['mcp-session-id'] as string | undefined

    // DELETE — close session
    if (req.method === 'DELETE' && sessionId) {
      const transport = sessions.get(sessionId)
      if (transport) {
        await transport.close()
        sessions.delete(sessionId)
      }
      res.writeHead(200)
      res.end()
      return
    }

    // Reuse existing session transport
    let transport = sessionId ? sessions.get(sessionId) : undefined

    if (!transport) {
      // New session — token is required
      if (!token) {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          error: 'unauthorized',
          error_description: 'Authorization: Bearer <token> header is required',
        }))
        return
      }

      transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => crypto.randomUUID(),
        onsessioninitialized: (id) => {
          sessions.set(id, transport!)
        },
      })

      transport.onclose = () => {
        const id = (transport as any).sessionId
        if (id) sessions.delete(id)
      }

      // Pass token into server so tools can use it without it being in tool args
      const server = createMcpServer(token)
      await server.connect(transport)
    }

    await transport.handleRequest(req, res)
  } catch (err: any) {
    console.error('[MCP] Error handling request:', err)
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Internal server error' }))
    }
  }
})

httpServer.listen(PORT, () => {
  console.log(`[MCP] PAR Level MCP server running on http://localhost:${PORT}/mcp`)
})

httpServer.on('error', (err: any) => {
  console.error('[MCP] Server error:', err)
  process.exit(1)
})
