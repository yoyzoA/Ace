import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react';
import { Drawer, useConfirm, useToast } from './ui';
import { getCategoryUsage, getErrorMessage, mergeCategory, removeCategory } from '../api/adminApi';

// The website's categories. Each has an icon on the site; anything else shows as a stray.
export const STANDARD_CATEGORIES = [
  'Laptops',
  'Computer Components',
  'Monitors & Displays',
  'Gaming',
  'Accessories',
  'Cables & Adapters',
  'Networking',
  'Printers & Supplies',
  'Audio',
  'Security & Surveillance',
  'Storage',
  'Tablets',
  'Gadgets & Electronics',
  'Wearables',
  'Smart Home',
  'Office & Media',
  'Tools & Mobility',
  'Toys'
];

const isStandard = (name) => STANDARD_CATEGORIES.includes(name);

// A guess only when the stray name clearly points at one category (e.g. LAP → Laptops).
const guessFor = (name) => {
  const key = String(name).trim().toLowerCase();
  if (key.length < 2) return '';
  const hits = STANDARD_CATEGORIES.filter((c) => c.toLowerCase().startsWith(key) || c.toLowerCase() === key + 's');
  return hits.length === 1 ? hits[0] : '';
};

export default function CategoryCleanup({ open, onClose, onChanged, onShowProducts }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [targets, setTargets] = useState({});
  const [busy, setBusy] = useState('');

  const load = async () => {
    setError('');
    try {
      const data = await getCategoryUsage();
      setRows(data);
      const next = {};
      data.forEach((r) => {
        if (!isStandard(r.name)) next[r.name] = guessFor(r.name);
      });
      setTargets(next);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  useEffect(() => {
    if (open) load();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const strays = useMemo(() => (rows || []).filter((r) => !isStandard(r.name)), [rows]);
  const standard = useMemo(() => (rows || []).filter((r) => isStandard(r.name)), [rows]);
  const destinations = useMemo(() => {
    const extra = strays.filter((r) => r.name && r.products > 0).map((r) => r.name);
    return [...STANDARD_CATEGORIES, ...extra];
  }, [strays]);

  const move = async (row) => {
    const to = targets[row.name];
    if (!to) return;
    const ok = await confirm({
      title: `Move ${row.products} products to “${to}”?`,
      message: `Every product in “${row.name || '(no category)'}” moves to “${to}”, and “${row.name || '(no category)'}” disappears from the list. ${row.shown} of them are on the website.`,
      confirmLabel: 'Move products'
    });
    if (!ok) return;
    setBusy(row.name);
    try {
      const result = await mergeCategory(row.name, to);
      toast(`Moved ${result.moved} products to ${to}.`);
      await load();
      onChanged();
    } catch (err) {
      toast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBusy('');
    }
  };

  const remove = async (row) => {
    setBusy(row.name);
    try {
      await removeCategory(row.name);
      toast(`Removed “${row.name}”.`);
      await load();
      onChanged();
    } catch (err) {
      toast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBusy('');
    }
  };

  return (
    <Drawer open={open} onClose={onClose} title="Tidy categories" eyebrow="Products" width="max-w-xl" busy={Boolean(busy)}>
      {error ? <p className="rounded-lg bg-dangerSoft px-3 py-2 text-sm text-danger">{error}</p> : null}
      {!rows && !error ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading categories…
        </p>
      ) : null}

      {rows ? (
        <div className="space-y-6">
          <section className="space-y-3">
            <div>
              <h3 className="font-display text-base font-semibold text-ink">
                {strays.length ? `${strays.length} categories to fix` : 'All categories are tidy'}
              </h3>
              <p className="text-sm text-muted">
                These aren&apos;t website categories, so customers can&apos;t browse to them. Move their products into the right one.
              </p>
            </div>
            {strays.map((row) => (
              <div key={row.name || '(blank)'} className="rounded-xl border border-line p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 font-semibold text-ink">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
                      <span className="truncate">{row.name || '(no category)'}</span>
                    </p>
                    <p className="text-xs text-muted">
                      {row.products} products · {row.shown} on the website
                    </p>
                  </div>
                  {row.products > 0 ? (
                    <button type="button" className="btn-ghost shrink-0 px-2 py-1 text-xs" onClick={() => onShowProducts(row.name)}>
                      See products
                    </button>
                  ) : null}
                </div>
                {row.products > 0 ? (
                  <div className="mt-3 flex gap-2">
                    <select
                      className="field py-1.5"
                      value={targets[row.name] || ''}
                      onChange={(e) => setTargets((t) => ({ ...t, [row.name]: e.target.value }))}
                      aria-label={`Move ${row.name} products to`}
                    >
                      <option value="">Move to…</option>
                      {destinations
                        .filter((d) => d !== row.name)
                        .map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                    </select>
                    <button type="button" className="btn-primary shrink-0 py-1.5" disabled={!targets[row.name] || Boolean(busy)} onClick={() => move(row)}>
                      {busy === row.name ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Move
                    </button>
                  </div>
                ) : (
                  <button type="button" className="btn-secondary mt-3 py-1.5 text-xs" disabled={Boolean(busy)} onClick={() => remove(row)}>
                    <Trash2 className="h-3.5 w-3.5" /> Remove from the list (no products use it)
                  </button>
                )}
              </div>
            ))}
          </section>

          <section className="space-y-2">
            <h3 className="font-display text-base font-semibold text-ink">Website categories</h3>
            <ul className="divide-y divide-line rounded-xl border border-line text-sm">
              {STANDARD_CATEGORIES.map((name) => {
                const row = standard.find((r) => r.name === name);
                return (
                  <li key={name} className="flex items-center justify-between px-3 py-2">
                    <span className="text-ink">{name}</span>
                    <span className="text-xs text-muted">{row ? `${row.products} products · ${row.shown} shown` : 'empty'}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      ) : null}
    </Drawer>
  );
}
