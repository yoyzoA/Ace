import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { formatMoney, formatNumber, pageName, shortDay } from '../lib/format';
import { Bars, ErrorBox, Loading, Segmented, ShareList, Stat } from '../components/ui';

const RANGES = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' }
];

const Section = ({ title, hint, children }) => (
  <section className="card p-4">
    <h3 className="font-display text-base font-semibold">{title}</h3>
    {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    <div className="mt-3">{children}</div>
  </section>
);

export default function Stats({ refreshKey }) {
  const [range, setRange] = useState('7d');
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setStats(await api.stats(range));
    } catch (err) {
      setError(err.message);
    }
  }, [range]);

  useEffect(() => {
    setStats(null);
    load();
  }, [load, refreshKey]);

  const multiDay = stats?.byDay?.length > 1;
  const traffic = stats?.traffic;

  return (
    <div>
      <div className="px-4 pb-3">
        <Segmented options={RANGES} value={range} onChange={setRange} />
      </div>

      {error && <ErrorBox message={error} onRetry={load} />}
      {!stats && !error && <Loading />}

      {stats && (
        <div className="space-y-3 px-4 pb-6">
          <div className="grid grid-cols-2 gap-2.5">
            <Stat label="Sales" value={formatMoney(stats.sales.revenue, { short: true })} hint={`${stats.sales.delivered} delivered`} />
            <Stat label="New orders" value={formatNumber(stats.orders.placed)} hint={`${stats.orders.cancelled} cancelled`} />
            <Stat
              label="Waiting now"
              value={formatNumber(stats.orders.pending)}
              hint={`${formatMoney(stats.orders.pendingValue, { short: true })} to collect`}
              tone={stats.orders.pending ? 'warn' : undefined}
            />
            <Stat label="Average order" value={formatMoney(stats.sales.averageOrderValue, { short: true })} hint="delivered orders" />
          </div>

          {multiDay && (
            <Section title="Sales by day" hint="Counted on the day an order is marked delivered.">
              <Bars data={stats.byDay} valueKey="revenue" format={(v) => formatMoney(v)} labelFor={(d) => shortDay(d.date)} />
            </Section>
          )}

          {traffic && (
            <Section title="Website visitors" hint="A visit is one person browsing; a page view is each page they open.">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <p className="font-display text-2xl font-semibold tabular">{formatNumber(traffic.visits)}</p>
                  <p className="text-xs text-muted">visits</p>
                </div>
                <div>
                  <p className="font-display text-2xl font-semibold tabular">{formatNumber(traffic.views)}</p>
                  <p className="text-xs text-muted">page views</p>
                </div>
              </div>
              {multiDay && (
                <div className="mt-4">
                  <Bars data={stats.byDay} valueKey="visits" format={formatNumber} labelFor={(d) => shortDay(d.date)} />
                </div>
              )}
              {stats.orders.placed > 0 && traffic.visits > 0 && (
                <p className="mt-3 text-xs text-muted">
                  About 1 in {Math.max(1, Math.round(traffic.visits / stats.orders.placed))} visits ended in an order.
                </p>
              )}
            </Section>
          )}

          {traffic?.sources?.length > 0 && (
            <Section title="Where visitors came from">
              <ShareList rows={traffic.sources} />
            </Section>
          )}

          {traffic?.devices?.length > 0 && (
            <Section title="Devices">
              <ShareList rows={traffic.devices} />
            </Section>
          )}

          {traffic?.pages?.length > 0 && (
            <Section title="Most viewed pages">
              <ShareList rows={traffic.pages.map((p) => ({ key: p.path, label: pageName(p), count: p.views }))} total={traffic.views} />
            </Section>
          )}

          {stats.topProducts?.length > 0 && (
            <Section title="Best sellers" hint="Delivered orders in this period.">
              <ul className="divide-y divide-line">
                {stats.topProducts.map((p) => (
                  <li key={p.name} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className="shrink-0 tabular text-muted">
                      {p.quantity} sold · {formatMoney(p.revenue, { short: true })}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {stats.lowStock?.length > 0 && (
            <Section title="Running low" hint="Shown on the website with 1 or 2 left to sell.">
              <ul className="divide-y divide-line">
                {stats.lowStock.map((p) => (
                  <li key={p._id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className="chip shrink-0 bg-warnSoft text-warn">{p.available} left</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      )}
    </div>
  );
}
