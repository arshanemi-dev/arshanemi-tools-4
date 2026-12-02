import { NextResponse } from 'next/server'
import { jwtVerify } from 'jose'
import { COMING_SOON, COMING_SOON_PATH } from '@/lib/comingSoon'
import { comingSoonAccess } from '@/lib/comingSoonUnlock'

// Pages the Coming Soon gate leaves open, so a visitor can log in before
// entering the Coming Soon password.
const COMING_SOON_AUTH_PAGES = ['/login', '/forgot-password', '/reset-password']

const SECRET = new TextEncoder().encode(process.env.JWT_SECRET)
const PUBLIC_PATHS = ['/api/auth/login']

// Same cookie lib/auth.js's makeAuthCookie/ADMIN_COOKIE issue on a normal password login — not
// imported from there because that module pulls in next/headers' cookies(), which isn't the
// right API surface inside middleware (this file already reimplements JWT verification itself
// via `jose` directly for the same reason, rather than importing lib/auth.js's verifyToken).
const COOKIE_NAME = 'barmeto-token'
const ADMIN_COOKIE = 'admin-token'
function authCookie(token) {
  return {
    name: COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 60 * 60 * 24, // 1 day — matches access token
    path: '/',
  }
}

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:3001').split(',').map((o) => o.trim())

function setCorsHeaders(res, origin) {
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]
  res.headers.set('Access-Control-Allow-Origin', allowed)
  res.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
  res.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.headers.set('Access-Control-Allow-Credentials', 'true')
  res.headers.set('Vary', 'Origin')
}

export async function proxy(req) {
  const { pathname } = req.nextUrl
  const origin = req.headers.get('origin') || ''

  // Handle CORS preflight for all API routes
  if (req.method === 'OPTIONS' && pathname.startsWith('/api/')) {
    const res = new NextResponse(null, { status: 204 })
    setCorsHeaders(res, origin)
    return res
  }

  // Coming Soon gate (lib/comingSoon.js) — while it is on, every page shows
  // the Coming Soon screen in place, on whatever URL was asked for. /api/* is
  // left exactly as it was: the hub and the other tool apps call those routes
  // directly, and the screen itself reads /api/admin/theme.
  // The real app opens only for a logged-in account that also entered the
  // Coming Soon password (lib/comingSoonUnlock.js) — both are needed. The
  // sign-in pages stay reachable so a visitor opening this app directly can
  // log in first.
  if (COMING_SOON && !pathname.startsWith('/api/') && !COMING_SOON_AUTH_PAGES.includes(pathname)) {
    const { open, session } = await comingSoonAccess(req)
    if (!open) {
      // Tells the root layout to show the Coming Soon screen without the app
      // shell. Set here on the request, so a client can't fake its way past
      // the gate (a faked header only ever hides the app).
      const requestHeaders = new Headers(req.headers)
      requestHeaders.set('x-coming-soon', '1')
      const res = pathname === COMING_SOON_PATH
        ? NextResponse.next({ request: { headers: requestHeaders } })
        : NextResponse.rewrite(new URL(COMING_SOON_PATH, req.url), { request: { headers: requestHeaders } })
      // Logged in through the hub's handoff (lt_at) but not unlocked yet:
      // keep that session as a cookie (as the normal path below does), so the
      // reload after the password still knows who is logged in.
      if (session?.fromHandoff) {
        res.cookies.set(authCookie(session.token))
        if (session.payload.role === 'master_admin') res.cookies.set({ ...authCookie(session.token), name: ADMIN_COOKIE })
      }
      // Hub signed out: drop this app's session cookies too (same as below).
      if (req.nextUrl.searchParams.has('lt_out')) {
        res.cookies.set({ ...authCookie(''), maxAge: 0 })
        res.cookies.set({ ...authCookie(''), name: ADMIN_COOKIE, maxAge: 0 })
      }
      return res
    }
    if (pathname === COMING_SOON_PATH) return NextResponse.redirect(new URL('/', req.url))
  }

  // Hub signed out (lt_out=1 — see lib/tokenHandoff.js): drop this app's own
  // session cookies too, or this render and every API call after it keep
  // authenticating as whoever was signed in last. Deleted from the request as
  // well as the response, so this very render already sees no session. Pages
  // only — returning early for /api/* would skip the 401 gate below.
  if (!pathname.startsWith('/api/') && req.nextUrl.searchParams.has('lt_out')) {
    req.cookies.delete([COOKIE_NAME, ADMIN_COOKIE])
    const res = NextResponse.next({ request: { headers: new Headers(req.headers) } })
    res.cookies.set({ ...authCookie(''), maxAge: 0 })
    res.cookies.set({ ...authCookie(''), name: ADMIN_COOKIE, maxAge: 0 })
    res.headers.set('x-pathname', pathname)
    return res
  }

  const isAdminPath = pathname.startsWith('/api/admin')
  // Listing Tools pages themselves are NOT login-gated (see
  // app/listing-tools/layout.js and lib/authGate.js) — "requires auth" here
  // only still means something for /api/listing-tools/* (always a real
  // 401 below, same as any other protected API) and /api/admin/*. Any
  // authenticated role may reach the pages (not just master_admin/admin).
  const isListingToolsPath = pathname.startsWith('/listing-tools') || pathname.startsWith('/api/listing-tools')
  const requiresAuth = isAdminPath || isListingToolsPath

  // Non-admin API routes (e.g. /api/auth/*) and the standalone auth pages
  // (/login, ...): inject CORS headers where relevant and pass
  // through, but still stamp x-pathname so the root layout can tell these
  // full-bleed auth screens apart from regular public pages and skip the
  // site Header/Footer for them.
  if (!requiresAuth) {
    const res = NextResponse.next()
    res.headers.set('x-pathname', pathname)
    if (pathname.startsWith('/api/')) setCorsHeaders(res, origin)
    return res
  }

  // Theme is read by the public site (ThemeContext) for every visitor, so GET
  // must be readable without an admin session — PUT/DELETE still require auth.
  const isPublicThemeGet = pathname === '/api/admin/theme' && req.method === 'GET'
  const isPublic = isPublicThemeGet || PUBLIC_PATHS.some((p) => pathname.startsWith(p))
  if (isPublic) {
    const res = NextResponse.next()
    res.headers.set('x-pathname', pathname)
    setCorsHeaders(res, origin)
    return res
  }

  // Any authenticated role (master_admin / admin / user) gets an
  // 'barmeto-token' cookie on login; only master_admin additionally gets
  // 'admin-token'. Structural access to these paths is granted to any
  // logged-in role here — the layout and API routes below decide what each
  // role can actually see/do, same defense-in-depth pattern already used
  // elsewhere.
  const cookieToken = req.cookies.get('admin-token')?.value || req.cookies.get('barmeto-token')?.value
  // Cross-app SSO handoff (see lib/tokenHandoff.js) — root appends its own issued access token as
  // `lt_at` on this app's URL when opening it embedded in an iframe. That's normally only picked
  // up by client-side JS for *API calls* (a Bearer header attached from localStorage), but a
  // plain page *navigation* like this one never carries a custom header, and this middleware runs
  // server-side, before any client code exists to read localStorage at all — so without this, an
  // iframe-embedded first load always bounced to /login even carrying a perfectly valid token.
  // Verified below with the exact same jwtVerify() as the cookie path (connected mode already
  // requires this app's JWT_SECRET to match root's — see .env.example — so a real root-issued
  // token verifies here too); only a token that actually passes gets trusted.
  const handoffToken = !cookieToken ? req.nextUrl.searchParams.get('lt_at') : null
  // Every actual dashboard data call (SessionManager's fetch interceptor,
  // lib/tokenStore.js's authFetch) authenticates with this header, not a
  // cookie — it's the one channel guaranteed to work regardless of
  // third-party cookie policy (see components/admin/SessionManager.jsx).
  // Without also trusting it here, every /api/listing-tools/* and
  // /api/admin/* call made *after* the initial page load 401'd at this
  // middleware before ever reaching the route handler below (which already
  // accepts this same header via lib/auth.js's getAuthPayload) — even
  // though the visitor had a perfectly valid, currently-working token.
  const bearer = req.headers.get('Authorization')
  const bearerToken = !cookieToken && !handoffToken && bearer?.startsWith('Bearer ') ? bearer.slice(7) : null
  const token = cookieToken || handoffToken || bearerToken
  const isApi = pathname.startsWith('/api/')

  // No token, or (below) an invalid/expired one, on a page navigation: this
  // used to hard-redirect straight to /login — but this app has no page
  // that requires being signed in just to look at it (see
  // app/listing-tools/layout.js), and a full-page navigation has no way to
  // run the client-side silent-refresh flow SessionManager already does for
  // API calls. That made every access-token expiry (1 day) or missed SSO
  // handoff bounce a page-reload straight to /login even when the visitor
  // had a perfectly good refreshable session — now it renders through, and
  // only an actual authenticated action shows the shared login-required
  // modal (an unauthenticated /api/* call still 401s immediately below,
  // same as before — that's what the modal reacts to).
  if (!token) {
    if (isApi) {
      const res = NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      setCorsHeaders(res, origin)
      return res
    }
    const res = NextResponse.next()
    res.headers.set('x-pathname', pathname)
    setCorsHeaders(res, origin)
    return res
  }

  try {
    const { payload } = await jwtVerify(token, SECRET, { algorithms: ['HS256'] })
    // A purpose token (e.g. the hub's 5-minute password-reset token, same
    // secret) is not a login session.
    if (payload.purpose) throw new Error('not a session token')
    const res = NextResponse.next()
    res.headers.set('X-Admin-User', payload.name ?? '')
    res.headers.set('x-pathname', pathname)
    setCorsHeaders(res, origin)
    // First time this token's been seen (URL handoff, no cookie yet) — stamp it as a real cookie
    // right now, exactly like a normal password login would, so every request after this one
    // (including the very next navigation) is cookie-authenticated with no need for the query
    // param to still be there.
    if (handoffToken) {
      res.cookies.set(authCookie(handoffToken))
      if (payload.role === 'master_admin') res.cookies.set({ ...authCookie(handoffToken), name: ADMIN_COOKIE })
    }
    return res
  } catch {
    if (isApi) {
      const res = NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      setCorsHeaders(res, origin)
      return res
    }
    const res = NextResponse.next()
    res.headers.set('x-pathname', pathname)
    setCorsHeaders(res, origin)
    return res
  }
}

export const config = {
  matcher: [
    '/listing-tools/:path*',
    '/api/:path*',
    '/login',
    '/forgot-password',
    '/reset-password',
    // Every other page (/, /profile, an unknown URL) — matched only so the
    // Coming Soon gate above covers them too; with the gate off they pass
    // straight through. Skips Next's own files and anything with a file
    // extension (public/ images, icons, robots.txt, sitemap.xml).
    '/((?!api/|_next/|.*\\..*).*)',
  ],
}
