/**
 * MCP Client Registration Store
 *
 * Persists OAuth 2.0 Dynamic Client Registrations (RFC 7591) in Upstash Redis.
 * Keyed by client_id — stores the registered redirect_uris so /authorize can
 * validate the incoming redirect_uri against what was registered.
 *
 * Falls back to an in-memory Map for local dev without Redis.
 *
 * TTL: 90 days — long enough that registered MCP clients (Claude Desktop,
 * Claude Code) don't need to re-register on every session.
 */
import { Redis } from '@upstash/redis'

export interface McpClientRegistration {
  clientId: string
  clientName: string
  redirectUris: string[]
  tokenEndpointAuthMethod: 'none' // only public clients (PKCE-only) are supported
  registeredAt: number
}

const redis =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN,
      })
    : null

// In-memory fallback for local dev
const memoryStore = new Map<string, McpClientRegistration>()

const CLIENT_TTL_SECONDS = 90 * 24 * 60 * 60 // 90 days
const KEY_PREFIX = 'mcp:client:'

/**
 * Persist a client registration. Overwrites any existing registration for the same client_id.
 */
export async function storeClient(registration: McpClientRegistration): Promise<void> {
  if (redis) {
    await redis.set(
      `${KEY_PREFIX}${registration.clientId}`,
      JSON.stringify(registration),
      { ex: CLIENT_TTL_SECONDS }
    )
  } else {
    memoryStore.set(registration.clientId, registration)
  }
}

/**
 * Retrieve a client registration by client_id.
 * Returns null if the client is unknown or the registration has expired.
 */
export async function getClient(clientId: string): Promise<McpClientRegistration | null> {
  if (redis) {
    const raw = await redis.get(`${KEY_PREFIX}${clientId}`)
    if (!raw) return null
    try {
      return JSON.parse(raw as string) as McpClientRegistration
    } catch {
      return null
    }
  } else {
    return memoryStore.get(clientId) ?? null
  }
}

/**
 * Check whether a redirect_uri is registered for a given client_id.
 * Returns false if the client is unknown.
 */
export async function isRedirectUriAllowed(
  clientId: string,
  redirectUri: string
): Promise<boolean> {
  const client = await getClient(clientId)
  if (!client) return false
  return client.redirectUris.includes(redirectUri)
}
