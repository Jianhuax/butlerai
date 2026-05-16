import { redirect } from 'next/navigation'

// Sign-up is disabled — all users must be provisioned by an admin.
export default function SignUpPage() {
  redirect('/sign-in')
}
