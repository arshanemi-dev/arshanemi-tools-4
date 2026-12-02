import { NextResponse } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { tooManyAttempts, MINUTES } from '@/lib/rateLimit'
import { isUnlockPassword, makeUnlockCookie } from '@/lib/comingSoonUnlock'

// POST { password } → unlocks the Coming Soon screen for the logged-in
// account (lib/comingSoonUnlock.js). Login AND password are both needed:
// signed out it answers 401 { needsLogin } and sets nothing. Limited per
// address so the password can't be guessed in a loop.
export async function POST(req) {
  const limited = tooManyAttempts(req, 'coming-soon-unlock', { limit: 10, windowMs: 15 * MINUTES })
  if (limited) return limited

  const session = await getAuthPayload(req)
  if (!session?.userId) {
    return NextResponse.json({ error: 'Please log in first', needsLogin: true }, { status: 401 })
  }

  let body = {}
  try {
    body = await req.json()
  } catch {
    // empty or bad body — treated as a wrong password below
  }

  if (!isUnlockPassword(body?.password)) {
    return NextResponse.json({ error: 'Wrong password' }, { status: 403 })
  }

  const res = NextResponse.json({ ok: true })
  res.cookies.set(await makeUnlockCookie(session.userId))
  return res
}
