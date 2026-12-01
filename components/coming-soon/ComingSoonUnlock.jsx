'use client';
import { useEffect, useState } from 'react';
import { Settings, X, Loader2 } from 'lucide-react';
import styles from './ComingSoon.module.css';

// Gear button in the corner of the Coming Soon screen. Click → password box →
// right password → the page reloads into the real app (the server sets the
// unlock cookie — lib/comingSoonUnlock.js). The password is only checked on
// the server.
export default function ComingSoonUnlock() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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
      const res = await fetch('/api/coming-soon/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not check the password. Please try again.');
        setBusy(false);
        return;
      }
      // Full reload so the server sees the new cookie and shows the app.
      window.location.reload();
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
        onClick={() => setOpen(true)}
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
          </form>
        </div>
      )}
    </>
  );
}
