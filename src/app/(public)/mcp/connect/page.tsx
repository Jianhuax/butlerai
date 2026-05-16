'use client'

import { useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Image from 'next/image'
import { supabase } from '@/lib/supabase/smart-client'
import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import TextField from '@mui/material/TextField'
import Button from '@mui/material/Button'
import Alert from '@mui/material/Alert'
import CircularProgress from '@mui/material/CircularProgress'

function McpConnectForm() {
  const searchParams = useSearchParams()
  const callback = searchParams.get('callback')
  const state = searchParams.get('state')
  const mcpState = searchParams.get('mcp_state')

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!callback || !state || !mcpState) return

    setLoading(true)
    setError('')

    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password })

      if (authError || !data.session) {
        setError(authError?.message || 'Login failed')
        setLoading(false)
        return
      }

      const callbackUrl = new URL(callback)
      callbackUrl.searchParams.set('access_token', data.session.access_token)
      callbackUrl.searchParams.set('refresh_token', data.session.refresh_token ?? '')
      callbackUrl.searchParams.set('state', state)
      if (mcpState) callbackUrl.searchParams.set('mcp_state', mcpState)

      // Full browser navigation — carries httpOnly cookies to the callback route
      window.location.href = callbackUrl.toString()
    } catch (err: any) {
      setError(err.message || 'An unexpected error occurred')
      setLoading(false)
    }
  }

  // Direct navigation — no OAuth params present
  if (!callback || !state || !mcpState) {
    return (
      <Box className="flex min-h-screen w-full items-center justify-center bg-gray-50">
        <Paper
          elevation={0}
          sx={{ p: 4, width: '100%', maxWidth: 440, border: '1px solid', borderColor: 'grey.200', borderRadius: 3 }}
        >
          <Box className="mb-6 flex flex-col items-center">
            <Image src="/assets/images/logo/plx-icon-square.svg" alt="PAR level" width={48} height={48} className="mb-3" />
            <Typography variant="h5" fontWeight={700}>PAR level AI Connector</Typography>
            <Typography variant="body2" color="text.secondary" className="mt-1 text-center">
              Connect your AI assistant to your live inventory data
            </Typography>
          </Box>

          <Alert severity="info" className="mb-4">
            This page is opened automatically by your AI client (Claude Desktop, claude.ai, etc.) during the connection flow. You do not need to visit it directly.
          </Alert>

          <Typography variant="body2" color="text.secondary" className="mb-3">
            <strong>To connect your AI to PAR level:</strong>
          </Typography>
          <Box component="ol" sx={{ pl: 2, m: 0 }} className="text-sm text-gray-600 flex flex-col gap-1">
            <li>Open Claude Desktop or claude.ai</li>
            <li>Go to Settings → Connectors (or MCP Servers)</li>
            <li>Add server URL: <strong>https://app.parlevel.com/api/mcp</strong></li>
            <li>Click Connect — a login page will open automatically</li>
            <li>Sign in with your PAR level credentials</li>
          </Box>

          <Typography variant="caption" color="text.secondary" className="mt-4 block text-center">
            Your AI will have read access to your inventory. You can revoke access at any time from your account settings.
          </Typography>
        </Paper>
      </Box>
    )
  }

  return (
    <Box className="flex min-h-screen w-full items-center justify-center bg-gray-50">
      <Paper
        elevation={0}
        sx={{ p: 4, width: '100%', maxWidth: 400, border: '1px solid', borderColor: 'grey.200', borderRadius: 3 }}
      >
        <Box className="mb-6 flex flex-col items-center">
          <Image src="/assets/images/logo/plx-icon-square.svg" alt="PAR level" width={48} height={48} className="mb-3" />
          <Typography variant="h5" fontWeight={700}>Connect to PAR level</Typography>
          <Typography variant="body2" color="text.secondary" className="mt-1 text-center">
            Sign in to give your AI access to your inventory data
          </Typography>
        </Box>

        {error && (
          <Alert severity="error" className="mb-4">{error}</Alert>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <TextField
            label="Email"
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
            fullWidth
            autoFocus
          />
          <TextField
            label="Password"
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
            fullWidth
          />
          <Button
            type="submit"
            variant="contained"
            color="secondary"
            size="large"
            fullWidth
            disabled={loading || !email || !password}
          >
            {loading ? <CircularProgress size={22} color="inherit" /> : 'Authorize Access'}
          </Button>
        </form>

        <Typography variant="body2" color="text.secondary" className="mt-4 text-center">
          Don&apos;t have an account?{' '}
          <a
            href={`/sign-up?callback=${encodeURIComponent(callback ?? '')}&state=${encodeURIComponent(state ?? '')}&mcp_state=${encodeURIComponent(mcpState ?? '')}`}
            style={{ color: 'inherit', fontWeight: 600, textDecoration: 'underline' }}
          >
            Sign up
          </a>
        </Typography>

        <Typography variant="caption" color="text.secondary" className="mt-2 block text-center">
          This grants your AI read access to your PAR level inventory. You can revoke access at any time from your account settings.
        </Typography>
      </Paper>
    </Box>
  )
}

export default function McpConnectPage() {
  return (
    <Suspense>
      <McpConnectForm />
    </Suspense>
  )
}
