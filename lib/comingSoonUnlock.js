import { SignJWT, jwtVerify } from 'jose'

// Password unlock for the Coming Soon screen (lib/comingSoon.js).
//
// While the gate is on, the real app opens only when BOTH are true:
//   1. the visitor is logged in, and
//   2. that same account entered the Coming Soon password.
// The gear button on the screen (components/coming-soon/ComingSoonUnlock.jsx)
// sends the password to POST /api/coming-soon/unlock, which needs a login and
// sets the cookie below for that account only (the cookie keeps its user id).
// proxy.js checks both on every page request; logged out, or logged in as a
// different account, the Coming Soon screen shows again.
//
// Server-only (proxy.js, the API route) — the password must never reach the
// browser bundle. Reads process.env directly, not lib/env.js, because proxy.js
// imports this file (same as proxy.js itself does).
const COMING_SOON_PASSWORD = 'A$#123st'

export const UNLOCK_COOKIE = 'lt-preview'
const UNLOCK_PURPOSE = 'coming_soon_unlock'
const UNLOCK_DAYS = 30
const SECRET = new TextEncoder().encode(process.env.JWT_SECRET)

// Same session cookies lib/auth.js issues (not imported from there: it pulls
// in next/headers, which proxy.js can't use).
const SESSION_COOKIES = ['admin-token', 'barmeto-token']

// Constant-time string compare.
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export function isUnlockPassword(password) {
  return safeEqual(String(password ?? ''), COMING_SOON_PASSWORD)
}

async function verify(token) {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, SECRET, { algorithms: ['HS256'] })
    return payload
  } catch {
    return null
  }
}

// Signed, so nobody can make this cookie by hand to skip the password. It
// carries a `purpose`, so it is never accepted as a login (proxy.js and
// lib/auth.js reject purpose tokens as sessions).
//
// In production it is SameSite=None + Partitioned, so it also works while
// this app is open inside the hub's iframe (/tools/{slug}/use/).
export async function makeUnlockCookie(userId) {
  const token = await new SignJWT({ purpose: UNLOCK_PURPOSE, uid: String(userId) })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${UNLOCK_DAYS}d`)
    .sign(SECRET)
  const prod = process.env.NODE_ENV === 'production'
  return {
    name: UNLOCK_COOKIE,
    value: token,
    httpOnly: true,
    path: '/',
    maxAge: UNLOCK_DAYS * 86400,
    ...(prod ? { secure: true, sameSite: 'none', partitioned: true } : { sameSite: 'lax' }),
  }
}

// The account this unlock cookie belongs to, or null if it isn't valid.
async function unlockUserId(token) {
  const payload = await verify(token)
  return payload?.purpose === UNLOCK_PURPOSE && payload.uid ? String(payload.uid) : null
}

// The logged-in session on a page request: the hub's fresh handoff token in
// the URL (lt_at) first, then this app's own session cookies. The hub
// signed out (lt_out) → no session. → { payload, token, fromHandoff } | null
async function pageSession(req) {
  const params = req.nextUrl.searchParams
  if (params.has('lt_out')) return null
  const handoff = params.get('lt_at')
  const candidates = [handoff, ...SESSION_COOKIES.map((name) => req.cookies.get(name)?.value)]
  for (const token of candidates) {
    const payload = await verify(token)
    // Purpose tokens (password reset, this unlock) are never a login.
    if (payload?.userId && !payload.purpose) return { payload, token, fromHandoff: token === handoff }
  }
  return null
}

// For proxy.js: may this page request see the real app?
// → { open, session } — open only when logged in AND unlocked for that account.
export async function comingSoonAccess(req) {
  const session = await pageSession(req)
  if (!session) return { open: false, session: null }
  const uid = await unlockUserId(req.cookies.get(UNLOCK_COOKIE)?.value)
  return { open: uid === String(session.payload.userId), session }
}
