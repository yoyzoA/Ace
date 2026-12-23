import { useCallback, useEffect, useState } from 'react';
import { Gift, RefreshCw, Search, Users } from 'lucide-react';
import { Drawer, EmptyState, ErrorBanner, Skeleton, useConfirm, useToast } from '../components/ui';
import { adjustPoints, countPastOrders, freeStuckPoints, getErrorMessage, getPointsAccount, getPointsAccounts } from '../api/adminApi';
import { formatDate, formatMoney } from '../lib/format';

/*
  ACE points: every customer phone number with points, its history, changes by hand, and a
  one-time count of orders completed before the points program started.
*/

const number = new Intl.NumberFormat('en-US');
const fmt = (n) => number.format(Math.round(Number(n || 0)));

const KIND_LABELS = {
  earn: 'Earned on an order',
  'past-order': 'Earned on a past order',
  spend: 'Used on an order',
  expire: 'Expired',
  adjust: 'Changed by hand'
};

function CustomerPanel({ phone, onClose, onChanged }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [freeing, setFreeing] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [points, setPoints] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    setData(null);
    setError('');
    getPointsAccount(phone)
      .then((result) => active && setData(result))
      .catch((err) => active && setError(getErrorMessage(err)));
    return () => {
      active = false;
    };
  }, [phone]);

  const save = async (sign) => {
    const amount = Math.trunc(Number(points));
    if (!amount || amount < 0) {
      toast({ tone: 'error', message: 'Enter how many points, as a whole number.' });
      return;
    }
    setSaving(true);
    try {
      const result = await adjustPoints(phone, sign * amount, note);
      setData(result);
      setPoints('');
      setNote('');
      onChanged();
      toast(sign > 0 ? `Added ${amount} points.` : `Removed ${amount} points.`);
    } catch (err) {
      toast({ tone: 'error', message: getErrorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  const freeHeld = async () => {
    const ok = await confirm({
      title: 'Free stuck points?',
      message:
        'Points stay held only while a pending order uses them. This lets go of any held points that no pending order is using, so the customer can use them again.',
      confirmLabel: 'Free them'
    });
    if (!ok) return;
    setFreeing(true);
    try {
      const result = await freeStuckPoints(phone);
      setData(result);
      onChanged();
      toast(result.freed ? `Freed ${result.freed} points.` : 'Nothing was stuck: every held point belongs to a pending order.');
    } catch (err) {
      toast({ tone: 'error', message: getErrorMessage(err) });
    } finally {
      setFreeing(false);
    }
  };

  const account = data?.account;

  return (
    <Drawer open onClose={onClose} width="max-w-xl" eyebrow="ACE points" title={account?.name || account?.displayPhone || phone}>
      <div className="space-y-5">
        {error ? <ErrorBanner message={error} /> : null}
        {!data && !error ? <Skeleton className="h-24 w-full" /> : null}
        {account ? (
          <>
            <section className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-line p-3">
                <p className="text-xs text-muted">Free to use</p>
                <p className="font-display text-xl font-semibold tabular text-ink">{fmt(account.free)}</p>
                <p className="text-xs text-muted">{formatMoney(account.worth)} off</p>
              </div>
              <div className="rounded-xl border border-line p-3">
                <p className="text-xs text-muted">Held by pending orders</p>
                <p className="font-display text-xl font-semibold tabular text-ink">{fmt(account.held)}</p>
                {account.held > 0 ? (
                  <button type="button" className="mt-1 text-xs font-semibold text-accent hover:underline" onClick={freeHeld} disabled={freeing}>
                    {freeing ? 'Checking…' : 'Free stuck points'}
                  </button>
                ) : null}
              </div>
              <div className="rounded-xl border border-line p-3">
                <p className="text-xs text-muted">Expires</p>
                <p className="text-sm font-semibold text-ink">{account.expiresAt ? formatDate(account.expiresAt, false) : '—'}</p>
              </div>
            </section>
            <p className="text-xs text-muted">Phone: {account.displayPhone || account.phone}</p>

            <section className="space-y-2 rounded-xl border border-line p-4">
              <p className="eyebrow">Add or remove points</p>
              <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
                <input
                  type="number"
                  min="1"
                  step="1"
                  inputMode="numeric"
                  className="field tabular"
                  placeholder="Points"
                  value={points}
                  onChange={(e) => setPoints(e.target.value)}
                  aria-label="Points"
                />
                <input
                  className="field"
                  placeholder="Reason, e.g. returned item or welcome gift"
                  value={note}
                  maxLength={200}
                  onChange={(e) => setNote(e.target.value)}
                  aria-label="Reason"
                />
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className="btn-secondary text-danger" onClick={() => save(-1)} disabled={saving}>
                  Remove
                </button>
                <button type="button" className="btn-primary" onClick={() => save(1)} disabled={saving}>
                  {saving ? 'Saving…' : 'Add'}
                </button>
              </div>
            </section>

            <section className="rounded-xl border border-line">
              <p className="eyebrow px-4 pt-4">History</p>
              {data.entries?.length ? (
                <ul className="divide-y divide-line">
                  {data.entries.map((entry, index) => (
                    <li key={entry._id || index} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <div className="min-w-0">
                        <p className="text-ink">{KIND_LABELS[entry.kind] || entry.kind}</p>
                        <p className="truncate text-xs text-muted">
                          {formatDate(entry.createdAt)}
                          {entry.orderId ? ` · order #${String(entry.orderId).slice(-6).toUpperCase()}` : ''}
                          {entry.note ? ` · ${entry.note}` : ''}
                        </p>
                      </div>
                      <p className={`font-semibold tabular ${entry.points > 0 ? 'text-success' : 'text-danger'}`}>
                        {entry.points > 0 ? '+' : ''}
                        {fmt(entry.points)}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-3 text-sm text-muted">No points yet.</p>
              )}
            </section>
          </>
        ) : null}
      </div>
    </Drawer>
  );
}

export default function Points() {
  const toast = useToast();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [counting, setCounting] = useState(false);
  const [openPhone, setOpenPhone] = useState(null);

  const load = useCallback(async (text) => {
    setLoading(true);
    setError('');
    try {
      setData(await getPointsAccounts(text));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => load(search), search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [search, load]);

  const runPastOrders = async () => {
    const ok = await confirm({
      title: 'Count past orders?',
      message: `Gives points for the ${data?.pastOrdersToCount || 0} completed orders that haven't been counted yet. Each order is only ever counted once.`,
      confirmLabel: 'Count them'
    });
    if (!ok) return;
    setCounting(true);
    try {
      const result = await countPastOrders();
      toast(`Counted ${result.counted} orders: ${fmt(result.points)} points given.`);
      load(search);
    } catch (err) {
      toast({ tone: 'error', message: getErrorMessage(err) });
    } finally {
      setCounting(false);
    }
  };

  const rules = data?.rules;
  const accounts = data?.accounts || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">ACE points</p>
          <h1 className="page-title">Customers &amp; points</h1>
        </div>
        <button type="button" className="btn-secondary" onClick={() => load(search)} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {rules ? (
        <p className="text-sm text-muted">
          {rules.pointsPerDollar} point per $1 spent on items, given when an order is completed. {rules.pointsPerDollarOff} points = $1 off,
          from {rules.minToSpend} points. Points expire {rules.expiryMonths} months after a customer’s last completed order.
        </p>
      ) : null}

      {data?.pastOrdersToCount > 0 ? (
        <div className="flex flex-col gap-3 rounded-xl border border-accent bg-accent/5 p-4 sm:flex-row sm:items-center">
          <Gift className="h-5 w-5 shrink-0 text-accent" />
          <p className="flex-1 text-sm text-ink">
            {fmt(data.pastOrdersToCount)} completed orders haven’t been counted for points yet.
          </p>
          <button type="button" className="btn-primary" onClick={runPastOrders} disabled={counting}>
            {counting ? 'Counting…' : 'Count past orders'}
          </button>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="card p-4">
          <p className="text-xs font-semibold text-muted">Customers with points</p>
          <p className="mt-1 font-display text-2xl font-semibold tabular text-ink">{data ? fmt(data.customers) : '—'}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold text-muted">Points out there</p>
          <p className="mt-1 font-display text-2xl font-semibold tabular text-ink">{data ? fmt(data.pointsOut) : '—'}</p>
          {data ? <p className="text-xs text-muted">Worth {formatMoney(data.pointsOut / (rules?.pointsPerDollarOff || 100))} in discounts</p> : null}
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search phone number or name"
          className="field pl-9"
          aria-label="Search customers"
        />
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => load(search)} /> : null}

      {!data && !error ? (
        <Skeleton className="h-40 w-full" />
      ) : accounts.length ? (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-sunken/50 text-left text-xs text-muted">
              <tr>
                <th className="px-3 py-2 font-semibold">Customer</th>
                <th className="px-3 py-2 text-right font-semibold">Points</th>
                <th className="px-3 py-2 text-right font-semibold">Worth</th>
                <th className="hidden px-3 py-2 font-semibold sm:table-cell">Last earned</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {accounts.map((account) => (
                <tr key={account.phone} className="cursor-pointer hover:bg-sunken/40" onClick={() => setOpenPhone(account.phone)}>
                  <td className="px-3 py-2.5">
                    <p className="font-medium text-ink">{account.name || 'No name'}</p>
                    <p className="text-xs text-muted">{account.displayPhone}</p>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular text-ink">
                    {fmt(account.balance)}
                    {account.held ? <span className="block text-xs font-normal text-muted">{fmt(account.held)} held</span> : null}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular text-muted">{formatMoney(account.worth)}</td>
                  <td className="hidden px-3 py-2.5 text-muted sm:table-cell">
                    {account.lastEarnedAt ? formatDate(account.lastEarnedAt, false) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          icon={Users}
          title={search ? 'No customer found' : 'No points yet'}
          message={search ? 'Try another number or name.' : 'Customers get points when you mark their orders completed.'}
          action={
            search.replace(/\D/g, '').length >= 7 ? (
              <button type="button" className="btn-secondary" onClick={() => setOpenPhone(search.trim())}>
                Give points to {search.trim()}
              </button>
            ) : null
          }
        />
      )}

      {openPhone ? <CustomerPanel phone={openPhone} onClose={() => setOpenPhone(null)} onChanged={() => load(search)} /> : null}
    </div>
  );
}
