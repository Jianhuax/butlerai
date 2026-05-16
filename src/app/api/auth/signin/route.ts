/**
 * POST /api/auth/signin
 *
 * Signs in an existing user with email + password via Supabase,
 * then sets the `parlevel-auth` httpOnly cookie so middleware
 * allows access to the root page.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export async function POST(req: NextRequest) {
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const { email, password } = body

  if (!email || !password) {
    return NextResponse.json({ error: 'email and password are required' }, { status: 400 })
  }

  // Try local Supabase first, fall back to cloud
  const configs = [
    {
      url: process.env.NEXT_PUBLIC_LOCAL_SUPABASE_URL,
      key: process.env.NEXT_PUBLIC_LOCAL_SUPABASE_ANON_KEY,
    },
    {
      url: process.env.NEXT_PUBLIC_SUPABASE_URL,
      key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    },
  ].filter((c) => c.url && c.key)

  let session: any = null

  for (const config of configs) {
    const client = createClient(config.url!, config.key!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await client.auth.signInWithPassword({ email, password })
    if (!error && data.session) {
      session = data.session
      break
    }
  }

  if (!session) {
    return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 })
  }

  const response = NextResponse.json({
    success: true,
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
  })

  response.cookies.set('parlevel-auth', session.access_token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 7, // 7 days
    path: '/',
  })

  return response
}
