import { NextResponse } from 'next/server'
import { tooManyAttempts, MINUTES } from '@/lib/rateLimit'
import { isUnlockPassword, makeUnlockCookie } from '@/lib/comingSoonUnlock'

// POST { password } → sets the Coming Soon unlock cookie when the password is
// right (lib/comingSoonUnlock.js). Public: the Coming Soon screen has no
// session. Limited per address so the password can't be guessed in a loop.
export async function POST(req) {
  const limited = tooManyAttempts(req, 'coming-soon-unlock', { limit: 10, windowMs: 15 * MINUTES })
  if (limited) return limited

  let body = {}
  try {
    body = await req.json()
  } catch {
    // empty or bad body — treated as a wrong password below
  }

  if (!isUnlockPassword(body?.password)) {
    return NextResponse.json({ error: 'Wrong password' }, { status: 401 })
  }

  const res = NextResponse.json({ ok: true })
  res.cookies.set(await makeUnlockCookie())
  return res
}
