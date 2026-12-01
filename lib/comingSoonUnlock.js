import { SignJWT, jwtVerify } from 'jose'

// Password unlock for the Coming Soon screen (lib/comingSoon.js).
//
// The gear button on the screen (components/coming-soon/ComingSoonUnlock.jsx)
// sends the password to POST /api/coming-soon/unlock, which sets the cookie
// below. While it is valid, proxy.js and the root layout show the real app
// instead of the Coming Soon screen. Login and access rules still apply.
//
// Server-only (proxy.js, the layout, the API route) — the password must never
// reach the browser bundle. Reads process.env directly, not lib/env.js,
// because proxy.js imports this file (same as proxy.js itself does).
const COMING_SOON_PASSWORD = 'A$#123st'

export const UNLOCK_COOKIE = 'lt-preview'
const UNLOCK_PURPOSE = 'coming_soon_unlock'
const UNLOCK_DAYS = 30
const SECRET = new TextEncoder().encode(process.env.JWT_SECRET)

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

// Signed, so nobody can make this cookie by hand to skip the password. It
// carries a `purpose`, so it is never accepted as a login (proxy.js and
// lib/auth.js reject purpose tokens as sessions).
//
// In production it is SameSite=None + Partitioned, so it also works while
// this app is open inside the hub's iframe (/tools/{slug}/use/).
export async function makeUnlockCookie() {
  const token = await new SignJWT({ purpose: UNLOCK_PURPOSE })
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

export async function isUnlockToken(token) {
  if (!token) return false
  try {
    const { payload } = await jwtVerify(token, SECRET, { algorithms: ['HS256'] })
    return payload.purpose === UNLOCK_PURPOSE
  } catch {
    return false
  }
}
