/**
 * Loads .env before any other MCP imports.
 * Must be the first import in mcp-server.mts.
 * ES module imports are hoisted, but imports within this file
 * run before the rest of mcp-server.mts code executes.
 */
import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const envPath = resolve(__dirname, '.env')

try {
  const envContent = readFileSync(envPath, 'utf-8')
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx === -1) continue
    const key = trimmed.slice(0, eqIdx).trim()
    const raw = trimmed.slice(eqIdx + 1).trim()
    // Strip surrounding quotes
    const val = raw.replace(/^["']|["']$/g, '')
    if (key && !(key in process.env)) process.env[key] = val
  }
  console.log('[MCP] .env loaded from', envPath)
} catch {
  console.log('[MCP] No .env file found — using existing environment variables')
}
