import { useState } from 'react';
import { Lock } from 'lucide-react';
import { api, USE_MOCK } from '../lib/api';
import { Spinner } from '../components/ui';

export default function Login({ onSignedIn, notice }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (!password) return;
    setBusy(true);
    setError('');
    try {
      await api.signIn(password, 'Android phone');
      setPassword('');
      onSignedIn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="safe-top safe-bottom flex min-h-full flex-col justify-center px-6">
      <div className="mx-auto w-full max-w-sm">
        <img src="./app-icon.png" alt="" className="mx-auto h-16 w-16 rounded-2xl shadow-card" />
        <h1 className="mt-4 text-center font-display text-2xl font-semibold">ACE Admin</h1>
        <p className="mt-1 text-center text-sm text-muted">Orders, alerts and sales for acecomputerslb.com</p>

        {notice && <p className="mt-6 rounded-xl bg-warnSoft px-3.5 py-2.5 text-sm text-warn">{notice}</p>}

        <form onSubmit={submit} className="mt-6 space-y-3">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-muted">Phone app password</span>
            <input
              className="field"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={USE_MOCK ? 'Sample data: any password' : ''}
            />
          </label>
          {error && <p className="text-sm font-semibold text-danger">{error}</p>}
          <button type="submit" className="btn-primary w-full" disabled={busy || !password}>
            {busy ? <Spinner className="h-5 w-5 text-white" /> : <Lock className="h-4 w-4" />} Sign in
          </button>
        </form>
      </div>
    </div>
  );
}
