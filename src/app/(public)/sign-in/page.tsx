'use client'

import { useState, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'

function SignInForm() {
  const searchParams = useSearchParams()
  const router = useRouter()

  // Preserve MCP OAuth params so the flow continues after sign-in
  const callback = searchParams.get('callback')
  const state = searchParams.get('state')
  const mcpState = searchParams.get('mcp_state')

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')

    try {
      const res = await fetch('/api/auth/signin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })

      const data = await res.json()

      if (!res.ok) {
        setError(data.error || 'Sign in failed. Please try again.')
        setLoading(false)
        return
      }

      // Store token in localStorage so voice client tools can attach it to requests
      if (data.accessToken) {
        localStorage.setItem('parlevel-voice-token', data.accessToken)
      }

      // If we came from the MCP OAuth flow, continue it
      if (callback && state && mcpState) {
        const callbackUrl = new URL(callback)
        callbackUrl.searchParams.set('access_token', data.accessToken)
        callbackUrl.searchParams.set('refresh_token', data.refreshToken ?? '')
        callbackUrl.searchParams.set('state', state)
        callbackUrl.searchParams.set('mcp_state', mcpState)
        window.location.href = callbackUrl.toString()
        return
      }

      // Otherwise go to the root page (cookie is now set)
      router.push('/')
    } catch (err: any) {
      setError(err.message || 'An unexpected error occurred')
      setLoading(false)
    }
  }


  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#0d0a12] px-6 py-16">
      <div className="w-full max-w-md border border-[#F43F5E]/15 bg-[#1c1428] px-8 py-10">

        {/* Brand + heading */}
        <div className="mb-10 flex flex-col items-center gap-4 text-center">
          <p className="text-sm font-semibold uppercase tracking-[0.3em]"
            style={{ background: "linear-gradient(135deg, #F43F5E, #B92C9B)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
            Butler AI
          </p>
          <div>
            <h1 className="text-2xl font-light text-[#f2ede2]">Sign in</h1>
            <p className="mt-2 text-sm font-light text-[#9a9a9e]">
              Welcome back to your inventory
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-6 flex items-start gap-3 border border-red-900/40 bg-red-950/20 px-4 py-3 text-sm text-red-400">
            <svg className="mt-0.5 h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.28 7.22a.75.75 0 00-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 101.06 1.06L10 11.06l1.72 1.72a.75.75 0 101.06-1.06L11.06 10l1.72-1.72a.75.75 0 00-1.06-1.06L10 8.94 8.28 7.22z" clipRule="evenodd" />
            </svg>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          {/* Email */}
          <div>
            <label htmlFor="email" className="mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-[#F43F5E]">
              Email
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
              autoComplete="email"
              className="w-full border border-[#F43F5E]/20 bg-[#0d0a12] px-4 py-3 text-sm text-[#f2ede2] outline-none transition placeholder:text-[#565656] focus:border-[#F43F5E]/60 focus:ring-1 focus:ring-[#F43F5E]/10"
              placeholder="jane@hotel.com"
            />
          </div>

          {/* Password */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label htmlFor="password" className="text-xs font-semibold uppercase tracking-[0.2em] text-[#F43F5E]">
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-xs font-light text-[#9a9a9e] transition-colors hover:text-[#F43F5E]"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="w-full border border-[#F43F5E]/20 bg-[#0d0a12] px-4 py-3 pr-10 text-sm text-[#f2ede2] outline-none transition placeholder:text-[#565656] focus:border-[#F43F5E]/60 focus:ring-1 focus:ring-[#F43F5E]/10"
                placeholder="Your password"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute inset-y-0 right-3 flex items-center text-[#565656] transition-colors hover:text-[#9a9a9e] focus:outline-none"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                    <path d="M10 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" />
                    <path fillRule="evenodd" d="M.664 10.59a1.651 1.651 0 010-1.186A10.004 10.004 0 0110 3c4.257 0 7.893 2.66 9.336 6.41.147.381.146.804 0 1.186A10.004 10.004 0 0110 17c-4.257 0-7.893-2.66-9.336-6.41zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd" />
                  </svg>
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M3.28 2.22a.75.75 0 00-1.06 1.06l14.5 14.5a.75.75 0 101.06-1.06l-1.745-1.745a10.029 10.029 0 003.3-4.38 1.651 1.651 0 000-1.185A10.004 10.004 0 009.999 3a9.956 9.956 0 00-4.744 1.194L3.28 2.22zM7.752 6.69l1.092 1.092a2.5 2.5 0 013.374 3.373l1.091 1.092a4 4 0 00-5.557-5.557z" clipRule="evenodd" />
                    <path d="M10.748 13.93l2.523 2.523a10.003 10.003 0 01-9.935-4.63 1.651 1.651 0 010-1.185 10.04 10.04 0 012.114-2.948l1.52 1.52a4 4 0 005.778 4.643z" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !email || !password}
            className="mt-1 flex w-full items-center justify-center gap-3 px-4 py-3 text-sm font-light uppercase tracking-[0.2em] text-white transition-all duration-300 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            style={{ background: "linear-gradient(135deg, #F43F5E, #B92C9B)" }}
          >
            {loading ? (
              <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
              </svg>
            ) : (
              'Sign in'
            )}
          </button>
        </form>

      </div>
    </div>
  )
}

export default function SignInPage() {
  return (
    <Suspense>
      <SignInForm />
    </Suspense>
  )
}
