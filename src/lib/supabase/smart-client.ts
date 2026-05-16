/**
 * Automatically connects to local or cloud based on availability
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { RealtimeClient } from '@supabase/realtime-js'
import { envConfig } from '@/lib/config/environment'

class SmartSupabaseClient {
  private client: SupabaseClient | null = null
  private serverClient: SupabaseClient | null = null
  private cloudRealtimeClient: RealtimeClient | null = null
  private currentUrl: string = ''
  private currentServerUrl: string = ''

  getClient(): SupabaseClient {
    const config = envConfig.getConfig()
    const url = config.url || envConfig.LOCAL_URL
    const anonKey = config.anonKey || envConfig.LOCAL_ANON_KEY

    if (typeof window !== 'undefined') {
      const customKey = 'parlevel-auth-session'
      const existing = localStorage.getItem(customKey)
      if (!existing) {
        // Supabase default key pattern: sb-<ref>-auth-token
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i)
          if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) {
            const val = localStorage.getItem(k)
            if (val) {
              localStorage.setItem(customKey, val)
              break
            }
          }
        }
      }
    }

    // If URL changed, clear stale session to prevent Invalid Refresh Token errors,
    // then recreate client for the new URL.
    if (!this.client || this.currentUrl !== url) {
      if (typeof window !== 'undefined' && this.currentUrl && this.currentUrl !== url) {
        localStorage.removeItem('parlevel-auth-session')
      }
      this.currentUrl = url

      this.client = createClient(url, anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storageKey: 'parlevel-auth-session',
        },
        realtime: {
          params: {
            eventsPerSecond: 10,
          },
        },
        global: {
          headers: {
            'x-client-mode': config.mode,
          },
        },
      })
    }

    return this.client
  }

  /**
   * Always returns a RealtimeClient connected to the CLOUD Supabase instance.
   * Uses @supabase/realtime-js directly (no GoTrueClient) to avoid the
   * "Multiple GoTrueClient instances" warning in the browser.
   */
  getCloudRealtimeClient(): RealtimeClient | null {
    const cloudUrl = envConfig.CLOUD_URL
    const cloudKey = envConfig.CLOUD_ANON_KEY
    if (!cloudUrl || !cloudKey) return null

    const isOfflinePlaceholder =
      cloudKey === 'invalid-key' ||
      cloudUrl.toLowerCase().includes('offline')
    if (isOfflinePlaceholder) return null

    if (!this.cloudRealtimeClient) {
      const realtimeUrl = `${cloudUrl}/realtime/v1`
        .replace('https://', 'wss://')
        .replace('http://', 'ws://')
      this.cloudRealtimeClient = new RealtimeClient(realtimeUrl, {
        params: { apikey: cloudKey, eventsPerSecond: 10 },
      })
    }
    return this.cloudRealtimeClient
  }

  getServiceClient(): SupabaseClient {
    const config = envConfig.getConfig()
    // Use the correct service role key for the current mode (local vs cloud)
    const serviceRoleKey = config.serviceRoleKey

    // Fall back to local URL/key when offline placeholder mode
    const url = config.url || envConfig.LOCAL_URL
    const key = serviceRoleKey || envConfig.LOCAL_SERVICE_KEY || envConfig.LOCAL_ANON_KEY

    // Recreate if URL changed
    if (!this.serverClient || this.currentServerUrl !== url) {
      this.currentServerUrl = url
      this.serverClient = createClient(url, key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          storageKey: 'parlevel-service-client',
        },
        global: {
          headers: {
            'x-client-mode': config.mode,
          },
        },
      })
    }

    return this.serverClient
  }

  /**
   * Force reconnect to local or cloud
   */
  async reconnect(mode?: 'local' | 'cloud') {
    if (mode) {
      envConfig.setMode(mode)
    } else {
      await envConfig.checkLocalAvailability()
    }

    // Clear both clients so they are recreated with the new URL
    this.client = null
    this.serverClient = null
    this.currentUrl = ''
    this.currentServerUrl = ''

    // Create new client
    return this.getClient()
  }

  getStatus() {
    const config = envConfig.getConfig()
    return {
      mode: config.mode,
      url: config.url,
      connected: !!this.client,
    }
  }
}

const smartClient = new SmartSupabaseClient()

// Dynamic proxy:
// - Server-side (API routes): uses service role key → bypasses RLS
// - Client-side (browser):    uses anon key → respects RLS
export const supabase = new Proxy({} as SupabaseClient, {
  get(_target, prop: string | symbol) {
    const client = typeof window === 'undefined'
      ? smartClient.getServiceClient()  // service role — bypasses RLS in API routes
      : smartClient.getClient()         // anon key — respects RLS in browser
    const value = (client as any)[prop]
    return typeof value === 'function' ? value.bind(client) : value
  }
})
export const reconnectSupabase = smartClient.reconnect.bind(smartClient)
export const getSupabaseStatus = smartClient.getStatus.bind(smartClient)

export const getSupabaseClient = () => smartClient.getClient()
export const getServerClient = () => smartClient.getServiceClient()

/**
 * Always-LOCAL service client — used in auth-middleware to try validating
 * a token that was issued by local Supabase.
 * Cached singleton so only one GoTrueClient instance is created.
 */
let _localServiceClient: SupabaseClient | null = null
export function getLocalServiceClient(): SupabaseClient | null {
  if (_localServiceClient) return _localServiceClient
  const url = envConfig.LOCAL_URL
  const key = envConfig.LOCAL_SERVICE_KEY || envConfig.LOCAL_ANON_KEY
  if (!url || !key) return null
  _localServiceClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: 'parlevel-local-service' },
  })
  return _localServiceClient
}

/**
 * Always-CLOUD service client — used in auth-middleware to try validating
 * a token that was issued by cloud Supabase.
 * Cached singleton so only one GoTrueClient instance is created.
 */
let _cloudServiceClient: SupabaseClient | null = null
export function getCloudServiceClient(): SupabaseClient | null {
  if (_cloudServiceClient) return _cloudServiceClient
  const url = envConfig.CLOUD_URL
  const key = envConfig.CLOUD_SERVICE_KEY || envConfig.CLOUD_ANON_KEY
  if (!url || !key) return null
  _cloudServiceClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: 'parlevel-cloud-service' },
  })
  return _cloudServiceClient
}

/**
 * Always-cloud realtime client (no GoTrueClient — realtime-only).
 * Ensures dashboard changes are heard even when the app is in local mode.
 */
export const getCloudRealtimeClient = (): RealtimeClient | null => smartClient.getCloudRealtimeClient()
