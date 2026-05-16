/**
 * Detects and manages local vs cloud Supabase connections
 */

export type EnvironmentMode = 'local' | 'cloud' | 'offline'

export interface SupabaseConfig {
  url: string
  anonKey: string
  serviceRoleKey: string
  mode: EnvironmentMode
}

class EnvironmentConfig {
  private currentMode: EnvironmentMode = 'local' // LOCAL-FIRST: prefer local server always
  // Always try local first when LOCAL_URL is configured — no feature flag needed
  private readonly localEnabled: boolean = true

    private localAvailable: boolean = (() => {
    const localUrl = process.env.NEXT_PUBLIC_LOCAL_SUPABASE_URL
    if (!localUrl) return false

    // Server-side: service key is preferred (bypasses RLS for API-route writes),
    // but anon key is acceptable as a fallback so we DON'T silently degrade to
    // cloud when the operator forgot to set SUPABASE_LOCAL_SERVICE_ROLE_KEY.
    // Without this fallback, every server-side write hits cloud while the
    // browser sees "Local Server" — operators were diagnosing this for hours.
    if (typeof window === 'undefined') {
      const serviceKey = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY
      const anonKey    = process.env.NEXT_PUBLIC_LOCAL_SUPABASE_ANON_KEY
      const hasAnyKey  = !!(serviceKey || anonKey)

      if (!serviceKey && anonKey) {
        // eslint-disable-next-line no-console
        console.warn(
          '[envConfig] SUPABASE_LOCAL_SERVICE_ROLE_KEY is missing — server-side ' +
          'writes will use the anon key and respect RLS. Add the service key to ' +
          '.env.local to enable RLS-bypassing API-route writes against local Supabase.',
        )
      }
      return hasAnyKey
    }

    // Browser: anon key is the only option.
    return !!process.env.NEXT_PUBLIC_LOCAL_SUPABASE_ANON_KEY
  })()

  // URLs
  readonly CLOUD_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
  readonly LOCAL_URL = process.env.NEXT_PUBLIC_LOCAL_SUPABASE_URL || ''
  
  // Anon keys
  readonly CLOUD_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
  readonly LOCAL_ANON_KEY = process.env.NEXT_PUBLIC_LOCAL_SUPABASE_ANON_KEY || ''

  // Service role keys (bypass RLS — server-side only)
  readonly CLOUD_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  readonly LOCAL_SERVICE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY || ''
  
  private hasValidCloudCredentials(): boolean {
    if (!this.CLOUD_URL || !this.CLOUD_ANON_KEY) return false
    if (this.CLOUD_ANON_KEY === 'invalid-key') return false
    if (this.CLOUD_URL.toLowerCase().includes('offline')) return false
    return true
  }

  /**
   * Get current Supabase configuration
   */
  getConfig(): SupabaseConfig {
    // Priority: Local first, then cloud, then offline
    if (this.localAvailable) {
      return {
        url: this.LOCAL_URL,
        anonKey: this.LOCAL_ANON_KEY || this.CLOUD_ANON_KEY,
        serviceRoleKey: this.LOCAL_SERVICE_KEY || this.LOCAL_ANON_KEY || this.CLOUD_ANON_KEY,
        mode: 'local'
      }
    }

    if (this.hasValidCloudCredentials()) {
      return {
        url: this.CLOUD_URL,
        anonKey: this.CLOUD_ANON_KEY,
        serviceRoleKey: this.CLOUD_SERVICE_KEY || this.CLOUD_ANON_KEY,
        mode: 'cloud'
      }
    }

    return {
      url: '',
      anonKey: '',
      serviceRoleKey: '',
      mode: 'offline'
    }
  }

  /**
   * Check if local Supabase is available AND has the expected tables.
   *
   * Behavior split by side:
   *   Server: NEVER flips localAvailable to false based on a probe failure.
   *           The server is a fixed deployment — local URL/keys are configured
   *           with intent, and a transient 2-second probe failure at module
   *           load (which happens routinely when Next.js and Supabase restart
   *           together) should not silently re-route every server-side write
   *           to cloud for the rest of the process lifetime. If local is
   *           genuinely down at request time, the API call fails loudly and
   *           the operator can debug; we do NOT silently degrade.
   *
   *   Browser: probe-driven. Browsers roam (laptop on home WiFi, then on
   *           hotel WiFi where the office IP isn't reachable) so a probe
   *           is the right way to sense connectivity. The interval recheck
   *           in the module-bottom `setInterval` keeps this fresh.
   */
  async checkLocalAvailability(): Promise<boolean> {
    // If no local URL is configured, skip straight to cloud — applies
    // both server- and browser-side.
    if (!this.LOCAL_URL) {
      this.localAvailable = false
      return false
    }

    const isServer = typeof window === 'undefined'

    // Server-side: trust the env config. Just report whether the URL looks
    // configured, but do NOT mutate localAvailable based on probe outcomes.
    if (isServer) {
      // Optional informational probe — surfaces a startup warning if local
      // appears down, but doesn't change routing.
      try {
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), 2000)
        const response = await fetch(`${this.LOCAL_URL}/rest/v1/`, {
          signal: controller.signal,
          headers: { 'apikey': this.LOCAL_ANON_KEY || this.CLOUD_ANON_KEY },
        })
        clearTimeout(timeoutId)
        if (!response.ok && response.status >= 500) {
          // eslint-disable-next-line no-console
          console.warn(
            `[envConfig] Local Supabase probe returned ${response.status}. ` +
            `Server stays in local mode (env-configured); subsequent requests will surface real errors if local is down.`,
          )
        }
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn(
          `[envConfig] Local Supabase probe failed at startup: ${err instanceof Error ? err.message : String(err)}. ` +
          `Server stays in local mode (env-configured); fix the local instance and writes will succeed.`,
        )
      }
      return this.localAvailable
    }

    // Browser-side: probe-driven sensing.
    try {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 2000)

      const response = await fetch(`${this.LOCAL_URL}/rest/v1/`, {
        signal: controller.signal,
        headers: {
          'apikey': this.LOCAL_ANON_KEY || this.CLOUD_ANON_KEY
        }
      })
      clearTimeout(timeoutId)

      if (response.status >= 500) {
        this.localAvailable = false
        return false
      }
    } catch {
      this.localAvailable = false
      return false
    }

    try {
      const apiKey = this.LOCAL_ANON_KEY || this.CLOUD_ANON_KEY
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 2000)

      const response = await fetch(
        `${this.LOCAL_URL}/rest/v1/products?select=id&limit=1`,
        {
          signal: controller.signal,
          headers: { apikey: apiKey, Authorization: `Bearer ${apiKey}` },
        }
      )

      clearTimeout(timeoutId)

      if (response.status === 404 || response.status === 400) {
        console.warn('Local Supabase running but tables missing — falling back to cloud')
        this.localAvailable = false
        return false
      }

      this.localAvailable = response.ok
      return this.localAvailable
    } catch {
      this.localAvailable = false
      return false
    }
  }

  /**
   * Force switch to specific mode
   */
  setMode(mode: EnvironmentMode) {
    this.currentMode = mode
    if (mode === 'local') {
      this.localAvailable = this.localEnabled
    } else if (mode === 'cloud') {
      this.localAvailable = false
    }
  }

  getCurrentMode(): EnvironmentMode {
    return this.getConfig().mode
  }

  isBrowser(): boolean {
    return typeof window !== 'undefined'
  }

  logConfig() {
    const config = this.getConfig()
    console.log('Environment Config:', {
      mode: config.mode,
      url: config.url,
      localAvailable: this.localAvailable,
      isBrowser: this.isBrowser()
    })
  }
}

export const envConfig = new EnvironmentConfig()

// Check local availability on startup (both server and browser).
// Log the resolved config side ("Local Server" vs "Cloud") plus, on the
// server, whether we'll have RLS bypass — operators were getting confused
// when the browser said "Local Server" but server-side writes silently
// went to cloud due to a missing service-role key.
envConfig.checkLocalAvailability().then((available) => {
  const isServer = typeof window === 'undefined'
  const where = available ? 'Local Server' : 'Cloud'
  if (isServer) {
    const hasServiceKey = !!process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY
    const rlsNote = available && !hasServiceKey
      ? ' (anon key — RLS enforced; add SUPABASE_LOCAL_SERVICE_ROLE_KEY to bypass)'
      : ''
    console.log(`Connection [server]: ${where}${rlsNote}`)
  } else {
    console.log(`Connection [browser]: ${where}`)
  }
}).catch(() => {
  console.log('Connection: Cloud (local unavailable)')
})

// Recheck every 30 seconds (browser only — server uses request-time checks)
if (typeof window !== 'undefined') {
  setInterval(() => {
    envConfig.checkLocalAvailability()
  }, 30000)
}
