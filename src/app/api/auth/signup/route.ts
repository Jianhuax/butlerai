import { NextResponse } from 'next/server'

// Sign-up is disabled — users are provisioned by an admin only.
export async function POST() {
  return NextResponse.json(
    { error: 'Self-registration is disabled. Contact your administrator.' },
    { status: 410 },
  )
}
