import { NextRequest, NextResponse } from 'next/server'

/**
 * Protects the root page — unauthenticated users are redirected to /sign-up.
 *
 * Auth state is tracked via the `parlevel-auth` httpOnly cookie, which is set
 * by /api/auth/signup and /api/auth/signin after a successful Supabase session.
 *
 * Public paths (sign-up, sign-in, MCP OAuth flow, API routes, static assets)
 * are always allowed through without a cookie.
 */

const PUBLIC_PREFIXES = [
  '/sign-in',
  '/mcp',
  '/api/',
  '/.well-known/',
  '/_next/',
  '/assets/',
  '/favicon',
]

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl

  // Allow all public paths through
  if (PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) {
    return NextResponse.next()
  }

  // Check for session cookie
  const session = req.cookies.get('parlevel-auth')
  if (!session?.value) {
    const signInUrl = req.nextUrl.clone()
    signInUrl.pathname = '/sign-in'
    signInUrl.search = ''
    return NextResponse.redirect(signInUrl)
  }

  return NextResponse.next()
}

export const config = {
  // Run on every route except static files
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
