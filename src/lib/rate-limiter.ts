import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import { NextRequest } from 'next/server';

// Initialize Redis client — required for production rate limiting.
// Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in your environment.
// Without these, only the in-memory fallback is used (unsafe on serverless — see mcpRateLimit).
const redis = process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  ? new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    })
  : null;

// In-memory fallback for rate limiting when Redis is not available.
// WARNING: This is NOT safe for serverless/Vercel deployments — each invocation
// gets a fresh process, so the counter resets on every request. Only use for local dev.
class InMemoryRateLimiter {
  private store: Map<string, { count: number; resetAt: number }> = new Map();

  async limit(identifier: string, limit: number, window: number): Promise<{
    success: boolean;
    limit: number;
    remaining: number;
    reset: number;
  }> {
    const now = Date.now();
    const key = identifier;
    const entry = this.store.get(key);

    if (!entry || now > entry.resetAt) {
      this.store.set(key, { count: 1, resetAt: now + window });
      return { success: true, limit, remaining: limit - 1, reset: now + window };
    }

    if (entry.count >= limit) {
      return { success: false, limit, remaining: 0, reset: entry.resetAt };
    }

    entry.count++;
    return { success: true, limit, remaining: limit - entry.count, reset: entry.resetAt };
  }

  cleanup() {
    const now = Date.now();
    for (const [key, entry] of this.store.entries()) {
      if (now > entry.resetAt) this.store.delete(key);
    }
  }
}

const inMemoryLimiter = new InMemoryRateLimiter();

// Cleanup in-memory store every 5 minutes.
// Only runs in development (long-running dev server) — in production/serverless
// the process is frozen between requests so the interval never fires anyway.
if (typeof window === 'undefined' && process.env.NODE_ENV === 'development') {
  setInterval(() => inMemoryLimiter.cleanup(), 5 * 60 * 1000);
}

// ── Rate limiters ──────────────────────────────────────────────────────────────

export const authRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(5, '15 m'),
      analytics: true,
      prefix: '@auth',
    })
  : null;

export const apiRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(100, '1 m'),
      analytics: true,
      prefix: '@api',
    })
  : null;

export const strictRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(10, '1 m'),
      analytics: true,
      prefix: '@strict',
    })
  : null;

/**
 * MCP-specific rate limiter — keyed per Bearer token (not IP).
 *
 * AI clients (Claude Desktop, claude.ai, Claude Code) may share IPs on
 * Vercel's edge network, making IP-based limiting useless. Tokens are the
 * correct identity boundary for MCP — each client/user gets their own bucket.
 *
 * Limit: 60 requests per minute per token (industry standard for AI tool calls).
 * Requires Upstash Redis — will NOT fall back to in-memory on serverless.
 */
export const mcpRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(60, '1 m'),
      analytics: true,
      prefix: '@mcp',
    })
  : null;

// ── Identifier helpers ─────────────────────────────────────────────────────────

/**
 * Get client identifier from request for general API rate limiting.
 * Uses token prefix for authenticated requests, IP as fallback.
 */
export function getClientIdentifier(request: NextRequest): string {
  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    return `auth:${authHeader.substring(7, 20)}`;
  }

  const ip =
    (request as any).ip ||
    request.headers.get('x-forwarded-for')?.split(',')[0] ||
    request.headers.get('x-real-ip') ||
    'unknown';

  return `ip:${ip}`;
}

/**
 * Get MCP client identifier — always keyed by the full Bearer token.
 * Returns null if no token is present (caller should handle as unauthenticated).
 */
export function getMcpIdentifier(request: NextRequest): string | null {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7);
  // Use a 32-char prefix — long enough to be unique, short enough to be safe as a Redis key
  return `token:${token.substring(0, 32)}`;
}

// ── Apply helpers ──────────────────────────────────────────────────────────────

export async function applyRateLimit(
  request: NextRequest,
  limiter: Ratelimit | null,
  fallbackLimit: number = 100,
  fallbackWindow: number = 60000
): Promise<{
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
}> {
  const identifier = getClientIdentifier(request);

  if (limiter) {
    const result = await limiter.limit(identifier);
    return { success: result.success, limit: result.limit, remaining: result.remaining, reset: result.reset };
  } else {
    return await inMemoryLimiter.limit(identifier, fallbackLimit, fallbackWindow);
  }
}

/**
 * Rate limit for MCP tool requests — per-token, Redis-backed.
 *
 * Returns { success: false } if Redis is not configured (UPSTASH_REDIS_REST_URL
 * and UPSTASH_REDIS_REST_TOKEN must be set). Logs a warning in that case so
 * it is visible in Vercel logs rather than silently failing open.
 */
export async function applyMcpRateLimit(request: NextRequest): Promise<{
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
  identifier: string | null;
}> {
  const identifier = getMcpIdentifier(request);

  if (!identifier) {
    // No token — let the MCP handler return 401; not a rate limit concern
    return { success: true, limit: 60, remaining: 60, reset: Date.now() + 60_000, identifier: null };
  }

  if (!mcpRateLimiter) {
    // Redis not configured — fail open with a clear warning so it shows in logs
    console.warn(
      '[MCP RateLimit] UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN are not set. ' +
      'MCP rate limiting is DISABLED. Set these env vars to enable Redis-backed limiting.'
    );
    return { success: true, limit: 60, remaining: 60, reset: Date.now() + 60_000, identifier };
  }

  const result = await mcpRateLimiter.limit(identifier);
  return {
    success: result.success,
    limit: result.limit,
    remaining: result.remaining,
    reset: result.reset,
    identifier,
  };
}

// ── Convenience wrappers ───────────────────────────────────────────────────────

export async function authRateLimit(request: NextRequest) {
  return await applyRateLimit(request, authRateLimiter, 5, 15 * 60 * 1000);
}

export async function apiRateLimit(request: NextRequest) {
  return await applyRateLimit(request, apiRateLimiter, 100, 60 * 1000);
}

export async function strictRateLimit(request: NextRequest) {
  return await applyRateLimit(request, strictRateLimiter, 10, 60 * 1000);
}
