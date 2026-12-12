import { useEffect, useState } from 'react';
import { Bell, BellOff, LogOut } from 'lucide-react';
import { api, API_BASE_URL, USE_MOCK } from '../lib/api';
import { alertsAvailable, savedPushToken, turnOnAlerts } from '../lib/push';
import { Spinner } from '../components/ui';

const APP_VERSION = import.meta.env.VITE_APP_VERSION || 'dev';

export default function Settings({ onSignOut, showToast }) {
  const [server, setServer] = useState(null);
  const [hasToken, setHasToken] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.me().then(setServer).catch(() => setServer({ error: true }));
    savedPushToken().then((t) => setHasToken(Boolean(t)));
  }, []);

  const enable = async () => {
    setBusy(true);
    try {
      const result = await turnOnAlerts();
      if (result.status === 'on') {
        setHasToken(true);
        showToast('Order alerts are on for this phone.');
      } else if (result.status === 'denied') {
        showToast('Alerts are blocked. Allow notifications for ACE Admin in the phone settings.', 'error');
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  let alertText;
  if (!alertsAvailable()) alertText = 'This copy of the app was built without alerts. They need the Firebase setup described in the guide.';
  else if (server && server.alerts === false) alertText = "The store server can't send alerts yet. It needs the Firebase key described in the guide.";
  else if (hasToken) alertText = "You'll get an alert on this phone for each new order.";
  else alertText = 'Get an alert on this phone for each new order.';

  return (
    <div className="space-y-3 px-4 pb-6">
      <section className="card p-4">
        <div className="flex items-center gap-2">
          {hasToken ? <Bell className="h-5 w-5 text-success" /> : <BellOff className="h-5 w-5 text-muted" />}
          <h3 className="font-display text-base font-semibold">Order alerts</h3>
        </div>
        <p className="mt-1 text-sm text-muted">{alertText}</p>
        {alertsAvailable() && (
          <button type="button" className={`${hasToken ? 'btn-secondary' : 'btn-primary'} mt-3 w-full`} onClick={enable} disabled={busy}>
            {busy ? <Spinner /> : null} {hasToken ? 'Set up alerts again' : 'Turn on alerts'}
          </button>
        )}
      </section>

      <section className="card p-4 text-sm">
        <h3 className="font-display text-base font-semibold">About</h3>
        <dl className="mt-2 space-y-1.5 text-muted">
          <div className="flex justify-between gap-3">
            <dt>App version</dt>
            <dd className="tabular text-ink">{APP_VERSION}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>Store server</dt>
            <dd className="truncate text-ink">{USE_MOCK ? 'Sample data' : API_BASE_URL.replace(/^https?:\/\//, '')}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>Phones getting alerts</dt>
            <dd className="tabular text-ink">{server?.devices ?? '—'}</dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-muted">Products, photos and prices are edited in ACE Admin on the shop computer.</p>
      </section>

      <button type="button" className="btn-secondary w-full" onClick={onSignOut}>
        <LogOut className="h-4 w-4" /> Sign out
      </button>
    </div>
  );
}
