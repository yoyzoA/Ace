import { useCallback, useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Globe, Info, Laptop, MousePointerClick, RefreshCw, Smartphone, Tablet } from 'lucide-react';
import { ErrorBanner, Skeleton, Thumb } from '../components/ui';
import { getErrorMessage, getTraffic } from '../api/adminApi';
import { formatMoney } from '../lib/format';

/*
  Website traffic from the store's own visit counter (no cookies, nothing that identifies a
  visitor), next to orders and sales for the same days.
*/

const RANGES = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' }
];
const RANGE_KEY = 'ace_admin_traffic_range';

const readRange = () => {
  try {
    const saved = localStorage.getItem(RANGE_KEY);
    return RANGES.some((r) => r.id === saved) ? saved : '30d';
  } catch {
    return '30d';
  }
};

const number = new Intl.NumberFormat('en-US');
const fmt = (n) => number.format(Math.round(Number(n || 0)));
const percent = (value, digits = 1) => `${(Number(value || 0) * 100).toFixed(digits)}%`;
// Dates from the server are Beirut calendar days ('2026-12-22'); show them without time zone shifts.
const dayDate = (day) => new Date(`${day}T12:00:00`);
const dayLabel = (day, options = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  dayDate(day).toLocaleDateString('en-GB', options);

/* Change against the same number of days before, e.g. "+12% vs previous 30 days". */
function Change({ now, before, comparable }) {
  if (!comparable) return <span className="text-xs text-muted">No earlier days to compare yet</span>;
  if (!before) return now ? <span className="text-xs text-muted">Up from none before</span> : <span className="text-xs text-muted">Same as before</span>;
  const change = (now - before) / before;
  if (Math.abs(change) < 0.005) return <span className="text-xs text-muted">Same as before</span>;
  const up = change > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${up ? 'text-success' : 'text-danger'}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {up ? '+' : ''}
      {Math.round(change * 100)}% <span className="font-normal text-muted">vs before</span>
    </span>
  );
}

function Kpi({ label, value, children }) {
  return (
    <div className="card p-4 sm:p-5">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className="mt-2 font-display text-2xl font-semibold tabular text-ink sm:text-[1.7rem]">{value}</p>
      <div className="mt-1 min-h-[1rem]">{children}</div>
    </div>
  );
}

/* Visits per day as bars, with the day's orders marked above each bar. */
function VisitsChart({ days }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(...days.map((d) => d.visits), 0);
  const step = max <= 20 ? 5 : max <= 100 ? 25 : max <= 500 ? 100 : max <= 2000 ? 500 : 1000;
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
  const W = 720;
  const H = 210;
  const left = 40;
  const bottom = 22;
  const plotW = W - left - 8;
  const plotH = H - bottom - 18;
  const slot = plotW / days.length;
  const barW = Math.max(2, Math.min(26, slot * 0.6));
  const y = (v) => 18 + plotH - (v / top) * plotH;
  const labelEvery = days.length > 31 ? 14 : days.length > 14 ? 5 : 1;
  const shown = hover !== null ? days[hover] : null;

  return (
    <div>
      <div className="mb-2 h-5 text-xs text-muted" aria-live="polite">
        {shown ? (
          <span>
            {dayLabel(shown.date)}: <span className="font-semibold text-ink">{fmt(shown.visits)} visits</span> · {fmt(shown.views)} pages ·{' '}
            {shown.orders} {shown.orders === 1 ? 'order' : 'orders'}
            {shown.revenue ? ` · ${formatMoney(shown.revenue, { short: true })} delivered` : ''}
          </span>
        ) : (
          <span className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-brand/60" /> Visits
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-warn" /> Days with orders
            </span>
            <span>Point at a bar to see the day.</span>
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Website visits by day">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={W - 8} y1={y(t)} y2={y(t)} stroke="rgb(var(--line))" strokeDasharray={t ? '3 4' : undefined} />
            <text x={left - 8} y={y(t)} dy="0.35em" textAnchor="end" fontSize="10" fill="rgb(var(--muted))">
              {t >= 1000 ? `${t / 1000}k` : t}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = left + i * slot + (slot - barW) / 2;
          const h = Math.max(d.visits ? 2 : 0, 18 + plotH - y(d.visits));
          const isLast = i === days.length - 1;
          return (
            <g key={d.date} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={left + i * slot} y={0} width={slot} height={18 + plotH} fill="transparent" />
              <rect
                x={x}
                y={18 + plotH - h}
                width={barW}
                height={h}
                rx={Math.min(4, barW / 2)}
                fill={hover === i || (hover === null && isLast) ? 'rgb(var(--accent))' : 'rgb(var(--brand) / 0.55)'}
              />
              {d.orders ? (
                <circle cx={left + i * slot + slot / 2} cy={Math.max(6, 18 + plotH - h - 7)} r={Math.min(4, Math.max(2.5, barW / 3))} fill="rgb(var(--warn))">
                  <title>{`${d.orders} ${d.orders === 1 ? 'order' : 'orders'}`}</title>
                </circle>
              ) : null}
              {i % labelEvery === 0 || isLast ? (
                <text x={left + i * slot + slot / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="rgb(var(--muted))">
                  {dayLabel(d.date, days.length > 7 ? { day: 'numeric', month: 'short' } : { weekday: 'short' })}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* A ranked list with a bar for each row's share of the biggest. */
function BarList({ rows, total, empty }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted">{empty}</p>;
  const most = rows[0].value || 1;
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-ink">{row.label}</span>
            <span className="shrink-0 tabular text-muted">
              <span className="font-semibold text-ink">{fmt(row.value)}</span>
              {total ? ` · ${percent(row.value / total, 0)}` : ''}
            </span>
          </div>
          <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-sunken">
            <span className="block h-full rounded-full bg-brand" style={{ width: `${(row.value / most) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

const deviceIcon = { Phone: Smartphone, Computer: Laptop, Tablet };

function Section({ title, note, children, className = '' }) {
  return (
    <section className={`card p-4 sm:p-5 ${className}`}>
      <div className="mb-3">
        <h2 className="font-display text-base font-semibold text-ink">{title}</h2>
        {note ? <p className="text-xs text-muted">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

/* Everything under the header, drawn from one traffic answer (null while loading). */
export function TrafficBody({ t, range, navigate }) {
  const rangeLabel = RANGES.find((r) => r.id === range)?.label.toLowerCase();
  const periodText = range === 'today' ? 'today' : `the last ${rangeLabel}`;
  // Only compare when the counter was already running for the whole earlier period.
  const comparable = Boolean(t?.countingSince && t.previous && t.countingSince <= t.previous.from);
  const startedLate = Boolean(t?.countingSince && t.countingSince > t.from);
  const steps = t?.steps;

  return (
    <>
      {t && !t.countingSince ? (
        <div className="flex gap-3 rounded-xl border border-accent/30 bg-accentSoft p-4 text-sm text-ink">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <div>
            <p className="font-semibold">No website visits counted yet</p>
            <p className="mt-1 text-muted">
              The website starts counting visits once this update is live on acecomputerslb.com. The first numbers show up here a few minutes after
              someone opens the site. Orders and sales below are already real.
            </p>
          </div>
        </div>
      ) : null}
      {startedLate ? (
        <p className="flex items-center gap-2 text-xs text-muted">
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
          Counting started on {dayLabel(t.countingSince, { day: 'numeric', month: 'long', year: 'numeric' })}, so earlier days show no visits.
        </p>
      ) : null}

      {/* Key numbers */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {t ? (
          <>
            <Kpi label={`Visits, ${periodText}`} value={fmt(t.totals.visits)}>
              <Change now={t.totals.visits} before={t.previous.visits} comparable={comparable} />
            </Kpi>
            <Kpi label="Pages viewed" value={fmt(t.totals.views)}>
              <span className="text-xs text-muted">{t.totals.visits ? `${t.totals.pagesPerVisit.toFixed(1)} pages per visit` : 'No visits yet'}</span>
            </Kpi>
            <Kpi label="Orders placed" value={fmt(t.totals.orders)}>
              <span className="text-xs text-muted">
                {formatMoney(t.totals.revenue, { short: true })} delivered{t.totals.cancelled ? ` · ${t.totals.cancelled} cancelled` : ''}
              </span>
            </Kpi>
            <Kpi label="Visits that ordered" value={t.totals.visits ? percent(t.totals.conversion) : '—'}>
              <span className="text-xs text-muted">Orders placed ÷ visits</span>
            </Kpi>
          </>
        ) : (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[104px] rounded-xl" />)
        )}
      </div>

      {/* Visits by day */}
      {range !== 'today' ? (
        <Section title="Visits by day" note={t ? `${dayLabel(t.from, { day: 'numeric', month: 'short' })} to ${dayLabel(t.to, { day: 'numeric', month: 'short' })}, Beirut time` : null}>
          {t ? <VisitsChart days={t.byDay} /> : <Skeleton className="h-52" />}
        </Section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Section title="Where visitors came from" note="The site that sent them, for the first page of each visit">
          {t ? (
            <BarList
              rows={t.sources.map((s) => ({ key: s.key, label: s.key === 'Direct' ? 'Direct (typed, bookmark or an app)' : s.key, value: s.count }))}
              total={t.totals.visits}
              empty="No visits in this period."
            />
          ) : (
            <Skeleton className="h-48" />
          )}
        </Section>

        <Section title="Most viewed pages">
          {t ? (
            <BarList
              rows={t.pages.map((p) => ({ key: p.path, label: p.label, value: p.views }))}
              empty="No pages viewed in this period."
            />
          ) : (
            <Skeleton className="h-48" />
          )}
        </Section>

        <Section title="Devices" note="Phone, computer or tablet, for each visit">
          {t ? (
            t.devices.length ? (
              <ul className="space-y-3">
                {t.devices.map((d) => {
                  const Icon = deviceIcon[d.key] || Globe;
                  return (
                    <li key={d.key} className="flex items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accentSoft text-accent">
                        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between text-sm">
                          <span className="text-ink">{d.key}</span>
                          <span className="tabular text-muted">
                            <span className="font-semibold text-ink">{fmt(d.count)}</span> · {percent(d.count / (t.totals.visits || 1), 0)}
                          </span>
                        </span>
                        <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-sunken">
                          <span className="block h-full rounded-full bg-brand" style={{ width: `${(d.count / (t.totals.visits || 1)) * 100}%` }} />
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-6 text-center text-sm text-muted">No visits in this period.</p>
            )
          ) : (
            <Skeleton className="h-32" />
          )}
        </Section>

        <Section title="Most viewed products" note="Views on the website, and units delivered in the same days" className="lg:col-span-2">
          {t ? (
            t.products.length ? (
              <ul className="-mx-2 grid gap-0.5 md:grid-cols-2 md:gap-x-4">
                {t.products.map((p) => (
                  <li key={p._id}>
                    <button
                      type="button"
                      onClick={() => navigate('products', { edit: String(p._id) })}
                      className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-sunken"
                    >
                      <Thumb src={p.image} size="h-9 w-9" />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{p.name}</span>
                      <span className="shrink-0 text-right text-xs text-muted">
                        <span className="block font-semibold tabular text-ink">{fmt(p.views)} views</span>
                        {p.sold ? `${p.sold} sold` : 'none sold'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-6 text-center text-sm text-muted">No product pages viewed in this period.</p>
            )
          ) : (
            <Skeleton className="h-40" />
          )}
        </Section>

        <Section title="How far shoppers get" note="Page views at each step of buying">
          {steps ? (
            <ol className="space-y-2">
              {[
                ['Visits', steps.visits],
                ['Product pages viewed', steps.productViews],
                ['Cart opened', steps.cart],
                ['Checkout opened', steps.checkout],
                ['Orders placed', steps.orders]
              ].map(([label, value], i) => (
                <li key={label} className="flex items-center gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sunken text-[11px] font-semibold text-muted">{i + 1}</span>
                  <span className="flex-1 text-sm text-ink">{label}</span>
                  <span className="text-sm font-semibold tabular text-ink">{fmt(value)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <Skeleton className="h-40" />
          )}
          <p className="mt-3 flex items-start gap-1.5 text-xs text-muted">
            <MousePointerClick className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Ad blockers can stop a page view from being counted, but every order is, so later steps can look a little high.
          </p>
        </Section>
      </div>

      <p className="text-xs text-muted">
        Counted by the website itself: no cookies and nothing that identifies a visitor. A visit is one browser tab session. Search engines and
        link previews are left out. Days follow Beirut time.
      </p>
    </>
  );
}

export default function Traffic({ navigate }) {
  const [range, setRange] = useState(readRange);
  const [state, setState] = useState({ data: null, loading: false, error: '' });

  const load = useCallback(async (which) => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const data = await getTraffic(which);
      setState({ data, loading: false, error: '' });
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error: getErrorMessage(error) }));
    }
  }, []);

  useEffect(() => {
    load(range);
    try {
      localStorage.setItem(RANGE_KEY, range);
    } catch {
      /* ignore */
    }
  }, [range, load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">acecomputerslb.com</p>
          <h1 className="page-title">Website traffic</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-line p-0.5 text-xs font-semibold" role="group" aria-label="Period">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`rounded-md px-2.5 py-1 ${range === r.id ? 'bg-accent text-white' : 'text-muted hover:text-ink'}`}
                aria-pressed={range === r.id}
              >
                {r.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn-secondary" onClick={() => load(range)} disabled={state.loading}>
            <RefreshCw className={`h-4 w-4 ${state.loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <ErrorBanner message={state.error} onRetry={() => load(range)} />

      <TrafficBody t={state.data} range={range} navigate={navigate} />
    </div>
  );
}
