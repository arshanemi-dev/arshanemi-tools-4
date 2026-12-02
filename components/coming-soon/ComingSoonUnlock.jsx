'use client';
import { useEffect, useState } from 'react';
import { Settings, X, Loader2, LogIn } from 'lucide-react';
import { isLoggedIn, getAccessToken, getRefreshToken, getStoredUser, refreshAccessToken } from '@/lib/tokenStore';
import { redirectToLogin } from '@/lib/authGate';
import styles from './ComingSoon.module.css';

// Gear button in the corner of the Coming Soon screen. The app opens only
// for a logged-in account that also enters the password
// (lib/comingSoonUnlock.js):
//   logged out → the box asks to log in first (inside the hub: the hub's own
//                sign-up / login pop-up; opened directly: this app's /login)
//   logged in  → password box → right password → the page reloads into the
//                real app.
// The password is only checked on the server.

const API = '/api/coming-soon/unlock';

function postPassword(password, token) {
  return fetch(API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ password }),
  });
}

// Reload this page carrying the session the way the hub hands it over
// (lib/tokenHandoff.js strips it again at once), so proxy.js sees who is
// logged in even if the session cookie didn't stick inside the iframe.
function reloadLoggedIn() {
  const url = new URL(window.location.href);
  const accessToken = getAccessToken();
  const refreshToken = getRefreshToken();
  if (accessToken && refreshToken) {
    url.searchParams.set('lt_at', accessToken);
    url.searchParams.set('lt_rt', refreshToken);
    const user = getStoredUser();
    if (user) url.searchParams.set('lt_u', JSON.stringify(user));
  }
  window.location.replace(url.toString());
}

export default function ComingSoonUnlock() {
  const [open, setOpen] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function openBox() {
    setNeedsLogin(!isLoggedIn());
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setPassword('');
    setError('');
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      setPassword('');
      setError('');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function submit(e) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError('');
    try {
      let res = await postPassword(password, getAccessToken());
      // Access token expired: refresh it once and try again.
      if (res.status === 401 && getRefreshToken()) {
        try {
          res = await postPassword(password, await refreshAccessToken());
        } catch {
          // refresh failed — the session is gone; handled as logged out below
        }
      }
      if (res.status === 401) {
        setNeedsLogin(true);
        setBusy(false);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not check the password. Please try again.');
        setBusy(false);
        return;
      }
      reloadLoggedIn();
    } catch {
      setError('Network error. Please try again.');
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={styles.gear}
        onClick={openBox}
        title="Open with password"
        aria-label="Open with password"
      >
        <Settings size={18} aria-hidden="true" />
      </button>

      {open && (
        <div
          className={styles.backdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <form
            className={styles.dialog}
            onSubmit={submit}
            role="dialog"
            aria-modal="true"
            aria-labelledby="coming-soon-unlock-title"
          >
            <div className={styles.dialogHead}>
              <h2 id="coming-soon-unlock-title">Open Auto Listing</h2>
              <button type="button" className={styles.close} onClick={close} aria-label="Close">
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {needsLogin ? (
              <>
                <p className={styles.dialogText}>
                  This tool is coming soon. Please log in first, then enter the password to use it.
                </p>
                <button
                  type="button"
                  className={styles.submit}
                  onClick={() => {
                    close();
                    redirectToLogin();
                  }}
                >
                  <LogIn size={16} aria-hidden="true" />
                  Log in
                </button>
              </>
            ) : (
              <>
                <p className={styles.dialogText}>This tool is coming soon. Enter the password to use it now.</p>
                <input
                  type="password"
                  autoFocus
                  autoComplete="off"
                  className={styles.input}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Password"
                />
                {error && <p className={styles.error}>{error}</p>}

                <button type="submit" className={styles.submit} disabled={!password || busy}>
                  {busy && <Loader2 size={16} className={styles.spin} aria-hidden="true" />}
                  {busy ? 'Checking…' : 'Open Tool'}
                </button>
              </>
            )}
          </form>
        </div>
      )}
    </>
  );
}
