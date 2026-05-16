/**
 * MCP OAuth Authorization Code Store
 *
 * Stores short-lived authorization codes issued during the OAuth 2.1 PKCE flow.
 * Uses Upstash Redis when available (same credentials as rate-limiter.ts),
 * falls back to an in-memory Map for local development.
 *
 * Codes are single-use and expire in 5 minutes.
 */
import { Redis } from '@upstash/redis'

export interface McpCodeData {
  accessToken: string
  refreshToken: string
  codeChallenge: string
  clientId: string    // bound at callback time; verified on token exchange and refresh
  redirectUri: string // bound at callback time; must match exactly on token exchange (RFC 6749 §4.1.3)
  expiresAt: number
}

// Reuse the same Redis instance pattern as src/lib/rate-limiter.ts
const redis =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN,
      })
    : null

// In-memory fallback for local dev (single-process only)
const memoryStore = new Map<string, McpCodeData>()

const CODE_TTL_SECONDS = 5 * 60 // 5 minutes
const KEY_PREFIX = 'mcp:code:'

/**
 * Store an authorization code. Single-use — consumeCode() deletes it.
 */
export async function storeCode(code: string, data: McpCodeData): Promise<void> {
  if (redis) {
    await redis.set(`${KEY_PREFIX}${code}`, JSON.stringify(data), { ex: CODE_TTL_SECONDS })
  } else {
    memoryStore.set(code, data)
    // Auto-expire from memory
    setTimeout(() => memoryStore.delete(code), CODE_TTL_SECONDS * 1000)
  }
}

/**
 * Retrieve and atomically delete an authorization code (single-use).
 * Returns null if the code doesn't exist or has expired.
 */
export async function consumeCode(code: string): Promise<McpCodeData | null> {
  if (redis) {
    // getdel is atomic — prevents race conditions and enforces single-use
    const raw = await redis.getdel(`${KEY_PREFIX}${code}`)
    if (!raw) return null
    try {
      return JSON.parse(raw as string) as McpCodeData
    } catch {
      return null
    }
  } else {
    const data = memoryStore.get(code)
    if (!data) return null
    memoryStore.delete(code) // single-use
    if (Date.now() > data.expiresAt) return null
    return data
  }
}
