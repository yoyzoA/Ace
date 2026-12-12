import { Loader2 } from 'lucide-react';

export const Spinner = ({ className = 'h-5 w-5' }) => <Loader2 className={`${className} animate-spin text-muted`} aria-hidden />;

export const Loading = ({ label = 'Loading…' }) => (
  <div className="flex items-center justify-center gap-2 py-16 text-muted">
    <Spinner /> {label}
  </div>
);

export const ErrorBox = ({ message, onRetry }) => (
  <div className="card m-4 p-4 text-sm">
    <p className="font-semibold text-danger">{message}</p>
    {onRetry && (
      <button type="button" className="btn-secondary mt-3 w-full" onClick={onRetry}>
        Try again
      </button>
    )}
  </div>
);

export const Empty = ({ title, children }) => (
  <div className="px-6 py-16 text-center">
    <p className="font-display text-lg font-semibold text-ink">{title}</p>
    {children && <p className="mt-1 text-sm text-muted">{children}</p>}
  </div>
);

// A row of choices where one is selected, like Today / 7 days / 30 days.
export const Segmented = ({ options, value, onChange }) => (
  <div className="flex rounded-xl bg-sunken p-1" role="tablist">
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        role="tab"
        aria-selected={value === option.value}
        onClick={() => onChange(option.value)}
        className={`flex-1 rounded-lg px-2 py-2 text-sm font-semibold transition-colors ${
          value === option.value ? 'bg-panel text-ink shadow-card' : 'text-muted'
        }`}
      >
        {option.label}
        {option.count != null && <span className="ml-1 tabular text-muted">{option.count}</span>}
      </button>
    ))}
  </div>
);

// Simple bar chart, one bar per day.
export const Bars = ({ data, valueKey, format = (v) => v, labelFor }) => {
  const max = Math.max(1, ...data.map((d) => Number(d[valueKey] || 0)));
  const showLabels = data.length <= 7;
  return (
    <div>
      <div className="flex h-28 items-end gap-[3px]" aria-hidden>
        {data.map((d) => (
          <div key={d.date} className="flex h-full flex-1 flex-col justify-end">
            <div
              className="min-h-[2px] rounded-t bg-accent/80"
              style={{ height: `${(Number(d[valueKey] || 0) / max) * 100}%` }}
              title={`${d.date}: ${format(d[valueKey])}`}
            />
          </div>
        ))}
      </div>
      {showLabels && labelFor && (
        <div className="mt-1 flex gap-[3px]">
          {data.map((d) => (
            <div key={d.date} className="flex-1 truncate text-center text-[10px] text-muted">
              {labelFor(d)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// A list of names with counts and a thin bar showing each one's share.
export const ShareList = ({ rows, total }) => {
  const sum = total || rows.reduce((s, r) => s + r.count, 0) || 1;
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-ink">{row.label || row.key}</span>
            <span className="tabular shrink-0 text-muted">{row.count.toLocaleString('en-US')}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-sunken">
            <div className="h-1.5 rounded-full bg-brand" style={{ width: `${Math.max(2, (row.count / sum) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
};

export const Stat = ({ label, value, hint, tone }) => (
  <div className="card p-3.5">
    <p className="eyebrow">{label}</p>
    <p className={`mt-1 font-display text-2xl font-semibold tabular ${tone === 'warn' ? 'text-warn' : 'text-ink'}`}>{value}</p>
    {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
  </div>
);

export const StatusChip = ({ status }) => {
  const styles = {
    Pending: 'bg-warnSoft text-warn',
    Completed: 'bg-successSoft text-success',
    Cancelled: 'bg-dangerSoft text-danger'
  };
  const labels = { Pending: 'Waiting', Completed: 'Delivered', Cancelled: 'Cancelled' };
  return <span className={`chip ${styles[status] || 'bg-sunken text-muted'}`}>{labels[status] || status}</span>;
};
