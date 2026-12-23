import { useCallback, useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { BarChart3, RefreshCw, Settings as SettingsIcon, ShoppingBag } from 'lucide-react';
import { api, loadSession, onSignedOut } from './lib/api';
import { forgetPushToken, listenForAlerts, renewAlerts, savedPushToken } from './lib/push';
import Login from './screens/Login';
import Orders from './screens/Orders';
import OrderDetail from './screens/OrderDetail';
import Stats from './screens/Stats';
import Settings from './screens/Settings';
import { Loading } from './components/ui';

const TABS = [
  { id: 'orders', label: 'Orders', icon: ShoppingBag },
  { id: 'stats', label: 'Sales & visits', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: SettingsIcon }
];

export default function App() {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('orders');
  const [openOrderId, setOpenOrderId] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState(null);

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  const showToast = useCallback((message, tone = 'ok') => {
    setToast({ message, tone, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    onSignedOut((message) => {
      setSignedIn(false);
      setOpenOrderId(null);
      setNotice(message);
    });
    loadSession().then((session) => {
      setSignedIn(Boolean(session));
      setReady(true);
    });
    listenForAlerts({
      onOrderTapped: (orderId) => {
        setTab('orders');
        setOpenOrderId(orderId);
        refresh();
      },
      onAlertWhileOpen: (notification) => {
        showToast(notification.title || 'New order');
        refresh();
      }
    });
    // Coming back to the app shows fresh numbers.
    const handle = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) refresh();
    });
    return () => {
      handle.then((h) => h.remove());
    };
  }, [refresh, showToast]);

  useEffect(() => {
    if (signedIn) renewAlerts();
  }, [signedIn]);

  const signOut = async () => {
    await api.signOut(await savedPushToken());
    await forgetPushToken();
    setSignedIn(false);
    setNotice('');
  };

  if (!ready) return <Loading label="Starting…" />;
  if (!signedIn) return <Login notice={notice} onSignedIn={() => { setNotice(''); setSignedIn(true); }} />;

  const current = TABS.find((t) => t.id === tab);

  return (
    <div className="flex h-full flex-col">
      <header className="safe-top flex items-center justify-between px-4 pb-3">
        <h1 className="font-display text-2xl font-semibold tracking-tight">{current.label}</h1>
        {tab !== 'settings' && (
          <button type="button" className="btn px-3 text-muted" onClick={refresh} aria-label="Refresh">
            <RefreshCw className="h-5 w-5" />
          </button>
        )}
      </header>

      <main className="flex-1 overflow-y-auto">
        {tab === 'orders' && <Orders refreshKey={refreshKey} onOpen={setOpenOrderId} />}
        {tab === 'stats' && <Stats refreshKey={refreshKey} />}
        {tab === 'settings' && <Settings onSignOut={signOut} showToast={showToast} />}
      </main>

      <nav className="safe-bottom grid grid-cols-3 border-t border-line bg-panel pt-1.5">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-semibold ${tab === id ? 'text-accent' : 'text-muted'}`}
            aria-current={tab === id ? 'page' : undefined}
          >
            <Icon className="h-5 w-5" />
            {label}
          </button>
        ))}
      </nav>

      {openOrderId && (
        <OrderDetail orderId={openOrderId} onClose={() => setOpenOrderId(null)} onChanged={refresh} showToast={showToast} />
      )}

      {toast && (
        <div
          key={toast.id}
          role="status"
          className={`fixed inset-x-4 bottom-24 z-40 rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-pop animate-fade-up ${
            toast.tone === 'error' ? 'bg-danger' : 'bg-sidebar'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
