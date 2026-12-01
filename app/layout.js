import './globals.css';
import InlineScript from '@/components/ui/InlineScript';
import { headers, cookies } from 'next/headers';
import { ThemeProvider } from '@/context/ThemeContext';
import SplashScreen from '@/components/ui/SplashScreen';
import SessionManager from '@/components/admin/SessionManager';
import AuthGateProvider from '@/components/auth/AuthGateProvider';
import { COMING_SOON } from '@/lib/comingSoon';
import { isUnlockToken, UNLOCK_COOKIE } from '@/lib/comingSoonUnlock';
import ComingSoon from '@/components/coming-soon/ComingSoon';

const SITE_URL = 'https://tools.barmeto.com';
const SITE_NAME = 'Barmeto Tools';
const OG_IMAGE = `${SITE_URL}/images/barmeto-logo.png`;

export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Barmeto Tools — Dashboard',
    template: '%s | Barmeto Tools',
  },
  description: 'Sign in to open every Barmeto tool your account has been granted access to.',
  robots: { index: false, follow: false },
  icons: {
    icon: [{ url: '/images/barmeto-logo.png', type: 'image/png', sizes: 'any' }],
    apple: [{ url: '/images/barmeto-logo.png', type: 'image/png' }],
    shortcut: '/images/barmeto-logo.png',
  },
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    title: 'Barmeto Tools — Dashboard',
    description: 'Sign in to open every Barmeto tool your account has been granted access to.',
    images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: SITE_NAME }],
  },
};

// Anti-FOUC theme init — applies the cached theme (same key/TTL as
// context/ThemeContext.jsx) to <html> before first paint, else light.
const THEME_INIT_SCRIPT = `(function(){var d=document.documentElement;try{var raw=localStorage.getItem('barmeto-theme-config');if(raw){var obj=JSON.parse(raw),data=obj.data,ts=obj.ts;if(Date.now()-ts<600000&&data&&data.mode){var mode=data.mode,colors=data[mode]||{},t=data.typography,br=data.borderRadius;d.setAttribute('data-theme',mode);for(var k in colors)d.style.setProperty('--color-'+k,colors[k]);function rgb(h){return[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)].join(',')}if(colors['accent'])d.style.setProperty('--color-accent-rgb',rgb(colors['accent']));if(colors['accent-light'])d.style.setProperty('--color-accent-light-rgb',rgb(colors['accent-light']));if(colors['accent-vivid'])d.style.setProperty('--color-accent-vivid-rgb',rgb(colors['accent-vivid']));if(colors['cyan'])d.style.setProperty('--color-cyan-rgb',rgb(colors['cyan']));if(t){if(t.fontFamily)d.style.setProperty('--font-sans',t.fontFamily+',ui-sans-serif,system-ui,sans-serif');if(t.scale!=null)d.style.setProperty('--si-font-scale',t.scale);}if(br)for(var k2 in br){if(k2!=='preset')d.style.setProperty(k2==='base'?'--radius':'--radius-'+k2,br[k2]);}return;}}}catch(e){}d.setAttribute('data-theme','light');})()`;

export default async function RootLayout({ children }) {
  const headersList = await headers()
  const pathname = headersList.get('x-pathname') || ''
  // Coming Soon gate (lib/comingSoon.js), skipped for anyone who entered the
  // Coming Soon password (lib/comingSoonUnlock.js — proxy.js checks the same).
  const cookieStore = await cookies()
  const comingSoon = COMING_SOON && !(await isUnlockToken(cookieStore.get(UNLOCK_COOKIE)?.value))
  // The Listing Tools shell manages its own fixed-viewport scroll region —
  // every other route needs normal document scrolling.
  // …except while the Coming Soon screen shows: every URL, /listing-tools
  // included, is then the Coming Soon screen, which scrolls.
  const isAdmin = !comingSoon && pathname.startsWith('/listing-tools')

  return (
    <html lang="en-IN" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <InlineScript id="theme-init" html={THEME_INIT_SCRIPT} />
        <link rel="icon" type="image/png" href="/images/barmeto-logo.png" />
        <link rel="shortcut icon" type="image/png" href="/images/barmeto-logo.png" />
        <link rel="apple-touch-icon" href="/images/barmeto-logo.png" />
      </head>
      <body className={`antialiased bg-background text-foreground ${isAdmin ? 'overflow-hidden' : 'min-h-screen'}`}>
        <ThemeProvider>
          {/* The Coming Soon screen has no session and nothing to sign in to —
              it keeps the theme and drops the rest. */}
          {comingSoon ? <ComingSoon /> : (
            <>
              <SplashScreen />
              <SessionManager />
              <AuthGateProvider>{children}</AuthGateProvider>
            </>
          )}
        </ThemeProvider>
      </body>
    </html>
  )
}
